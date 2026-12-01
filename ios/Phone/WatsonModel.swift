import Foundation
import Security
import SwiftUI
import UIKit

// One long conversation (like the Mac app), what Watson is doing now, and the settings. Saved on the
// phone only: the chat in Documents/chat.json, the API key in the Keychain.

struct ChatMessage: Codable, Identifiable, Hashable {
    enum Role: String, Codable { case user, watson }
    var id = UUID()
    var role: Role
    var text: String
    var at = Date()
    var spoken = false
    var failed = false
}

@MainActor
final class WatsonModel: ObservableObject {
    static let shared = WatsonModel()

    enum Phase: Equatable { case idle, listening, thinking, speaking }

    @Published private(set) var messages: [ChatMessage] = []
    @Published private(set) var phase: Phase = .idle
    @Published private(set) var heard = ""
    /// What Watson is doing right now ("Checking your calendar"), shown under the orb.
    @Published private(set) var step: String?
    @Published var muted: Bool = UserDefaults.standard.bool(forKey: "muted") {
        didSet { UserDefaults.standard.set(muted, forKey: "muted") }
    }
    @Published private(set) var hasKey = Keychain.read() != nil

    private let brain = Brain()
    private let voice = Voice()
    private let live = LiveActivity()
    private var turn: Task<Void, Never>?

    private init() {
        messages = Self.load()
        voice.onSpeakingDone = { [weak self] in
            guard let self, self.phase == .speaking else { return }
            self.phase = .idle
        }
    }

    // MARK: Talking

    /// The orb: listen, or stop whatever is going on (a tap while it talks stops the voice).
    func tapOrb() {
        switch phase {
        case .idle: Task { await listen() }
        case .listening: voice.finish()
        case .thinking: cancel()
        case .speaking:
            voice.stopSpeaking()
            phase = .idle
        }
    }

    func listen() async {
        guard phase == .idle || phase == .speaking else { return }
        guard await voice.authorize() else {
            append(.init(role: .watson, text: "I need the microphone and speech recognition. Turn them on in Settings → Watson.", failed: true))
            return
        }
        heard = ""
        phase = .listening
        Haptics.tap()
        live.start(.listening, title: "Listening", request: "")
        do {
            try voice.listen(onPartial: { [weak self] words in
                self?.heard = words
            }, onFinal: { [weak self] words in
                guard let self else { return }
                self.heard = ""
                if words.isEmpty {
                    self.phase = .idle
                    self.live.cancel()
                } else {
                    self.ask(words, spoken: true)
                }
            })
        } catch {
            phase = .idle
            live.cancel()
            append(.init(role: .watson, text: error.localizedDescription, failed: true))
        }
    }

    /// A request, typed or said. Said ones get a spoken answer (unless muted).
    func ask(_ text: String, spoken: Bool = false) {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty else { return }
        voice.stopSpeaking()
        append(.init(role: .user, text: words, spoken: spoken))
        phase = .thinking
        step = nil
        live.start(.thinking, title: "Thinking", request: words)
        let history = messages
        turn = Task { [weak self] in
            guard let self else { return }
            do {
                let answer = try await self.brain.reply(history: history, apiKey: Keychain.read()) { title in
                    Task { @MainActor in
                        self.step = title
                        self.live.update(.working, title: title)
                    }
                }
                if Task.isCancelled { return }
                self.step = nil
                self.append(.init(role: .watson, text: answer))
                self.live.finish(.done, answer: answer)
                Haptics.done()
                if spoken && !self.muted {
                    self.phase = .speaking
                    self.voice.speak(answer)
                } else {
                    self.phase = .idle
                }
            } catch {
                if Task.isCancelled { return }
                self.step = nil
                self.phase = .idle
                self.append(.init(role: .watson, text: error.localizedDescription, failed: true))
                self.live.finish(.error, answer: error.localizedDescription)
                Haptics.error()
            }
        }
    }

    func cancel() {
        turn?.cancel()
        turn = nil
        voice.cancel()
        voice.stopSpeaking()
        step = nil
        phase = .idle
        live.cancel()
    }

    /// watson://listen (widgets, the Lock Screen, Shortcuts) opens Watson listening.
    func open(_ url: URL) {
        guard url.scheme == "watson" else { return }
        if url.host == "listen" { Task { await listen() } }
    }

    // MARK: Settings

    func saveKey(_ key: String) {
        let k = key.trimmingCharacters(in: .whitespacesAndNewlines)
        if k.isEmpty { Keychain.delete() } else { Keychain.save(k) }
        hasKey = Keychain.read() != nil
    }

    func clearHistory() {
        messages = []
        save()
    }

    // MARK: Storage

    private func append(_ m: ChatMessage) {
        messages.append(m)
        // The chat is capped, like the Mac's history.
        if messages.count > 400 { messages.removeFirst(messages.count - 400) }
        save()
    }

    private static var file: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("chat.json")
    }

    private func save() {
        let data = try? JSONEncoder().encode(messages)
        try? data?.write(to: Self.file, options: [.atomic, .completeFileProtection])
    }

    private static func load() -> [ChatMessage] {
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([ChatMessage].self, from: data)) ?? []
    }
}

/// The Claude API key, in the iPhone's Keychain (never in files or logs).
enum Keychain {
    private static let service = "app.watsonvoice.phone"
    private static let account = "anthropic"

    static func save(_ value: String) {
        delete()
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        SecItemAdd(query as CFDictionary, nil)
    }

    static func read() -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete() {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        SecItemDelete(query as CFDictionary)
    }
}

@MainActor
enum Haptics {
    static func tap() { UIImpactFeedbackGenerator(style: .soft).impactOccurred() }
    static func done() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func error() { UINotificationFeedbackGenerator().notificationOccurred(.error) }
}
