import Foundation
import Security
import SwiftUI
import UIKit
import WidgetKit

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
    /// The voice's loudness while listening (0…1): the orb and the island's light swell with it.
    @Published private(set) var level: Double = 0
    /// What Watson is doing right now ("Checking your calendar"), shown under the orb.
    @Published private(set) var step: String?
    @Published var muted: Bool = UserDefaults.standard.bool(forKey: "muted") {
        didSet { UserDefaults.standard.set(muted, forKey: "muted") }
    }
    @Published private(set) var hasKey = Keychain.read() != nil
    /// Things you asked Watson to remember (shown on the Remembered widget).
    @Published private(set) var memories: [Memory] = []
    /// What the widgets show; saved to the App Group after every change.
    private var snapshot = WidgetSnapshot()

    private let brain = Brain()
    private let voice = Voice()
    private let live = LiveActivity()
    private var turn: Task<Void, Never>?

    private init() {
        messages = Self.load()
        memories = Self.loadMemories()
        snapshot = SharedStore.load()
        publishWidgets()
        voice.onLevel = { [weak self] v in
            guard let self, self.phase == .listening else { return }
            self.level = v
        }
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
                self.level = 0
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
                let answer = try await self.brain.reply(
                    history: history,
                    memories: self.memories.map(\.text),
                    apiKey: Keychain.read(),
                    onStep: { title in
                        Task { @MainActor in
                            self.step = title
                            self.live.update(.working, title: title)
                        }
                    },
                    onDone: { done in
                        Task { @MainActor in self.record(done) }
                    },
                    memory: { text, keep in
                        await MainActor.run { keep ? self.remember(text) : self.forget(text) }
                    })
                if Task.isCancelled { return }
                self.step = nil
                self.append(.init(role: .watson, text: answer))
                self.live.finish(.done, answer: answer)
                self.snapshot.lastPhase = .done
                self.snapshot.lastTitle = String(answer.prefix(120))
                self.snapshot.lastAt = Date()
                self.publishWidgets()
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
                self.snapshot.lastPhase = .error
                self.snapshot.lastTitle = error.localizedDescription
                self.snapshot.lastAt = Date()
                self.publishWidgets()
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
        level = 0
        phase = .idle
        live.cancel()
    }

    /// watson://listen (widgets, the Lock Screen, Shortcuts) opens Watson listening; watson://ask?q=… (a Quick
    /// asks tile) asks that right away, with a spoken answer unless muted.
    func open(_ url: URL) {
        guard url.scheme == "watson" else { return }
        switch url.host {
        case "listen": Task { await listen() }
        case "ask":
            let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "q" })?.value ?? ""
            if !q.isEmpty, phase == .idle || phase == .speaking { ask(q, spoken: true) }
        default: break
        }
    }

    // MARK: What Watson did, what it remembers (the widgets)

    /// A tool that acted goes on Done for you, in Watson's own words ("Added “Dentist” on Tuesday…").
    private func record(_ done: Brain.ToolDone) {
        let kind: ActionKind
        switch done.name {
        case "add_calendar_event": kind = .calendar
        case "add_reminder": kind = .reminder
        case "remember", "forget": kind = .memory
        default: return // reading isn't something done for you
        }
        let first = done.result.split(separator: ".").first.map(String.init) ?? done.result
        let title = done.ok ? first : "Couldn't: \(done.input.isEmpty ? first : done.input)"
        snapshot.actions.append(ActionItem(kind: kind, title: String(title.prefix(80)), at: Date(), ok: done.ok))
        // A week is plenty: the widget shows today.
        snapshot.actions = Array(snapshot.actions.filter { $0.at > Date().addingTimeInterval(-7 * 86_400) }.suffix(60))
        publishWidgets()
    }

    func remember(_ text: String) -> String {
        if memories.contains(where: { $0.text.caseInsensitiveCompare(text) == .orderedSame }) { return "Already remembered: \(text)." }
        memories.insert(Memory(text: String(text.prefix(200)), at: Date()), at: 0)
        memories = Array(memories.prefix(30))
        saveMemories()
        return "Remembered: \(text)."
    }

    func forget(_ text: String) -> String {
        let words = text.lowercased().split(separator: " ").map(String.init).filter { $0.count > 2 }
        let match = memories.filter { m in
            let t = m.text.lowercased()
            return t == text.lowercased() || (!words.isEmpty && words.allSatisfy { t.contains($0) })
        }
        if match.isEmpty { return "Nothing remembered matches “\(text)”." }
        if match.count > 1 { return "Several things match: \(match.map(\.text).joined(separator: "; ")). Ask which one; nothing was forgotten." }
        memories.removeAll { $0.id == match[0].id }
        saveMemories()
        return "Forgot: \(match[0].text)."
    }

    func forget(id: UUID) {
        memories.removeAll { $0.id == id }
        saveMemories()
    }

    /// The asks you make most (said at least twice, short), then ones for the time of day: four tiles.
    private func quickAsks() -> [QuickAsk] {
        var counts: [String: (text: String, n: Int)] = [:]
        for m in messages where m.role == .user && m.text.count <= 48 {
            let key = m.text.lowercased().trimmingCharacters(in: .punctuationCharacters.union(.whitespaces))
            counts[key] = (m.text, (counts[key]?.n ?? 0) + 1)
        }
        let frequent = counts.values.filter { $0.n >= 2 }.sorted { $0.n > $1.n }.prefix(2)
        let hues = [0.55, 0.88]
        var asks: [QuickAsk] = frequent.enumerated().map { i, f in
            QuickAsk(title: String(f.text.prefix(18)), query: f.text, symbol: "arrow.uturn.backward.circle.fill", hue: hues[i % hues.count])
        }
        for d in WidgetSnapshot.defaultAsks() where asks.count < 4 && !asks.contains(where: { $0.query == d.query }) { asks.append(d) }
        return asks
    }

    private func publishWidgets() {
        snapshot.memories = memories
        snapshot.quickAsks = quickAsks()
        SharedStore.save(snapshot)
        WidgetCenter.shared.reloadAllTimelines()
    }

    private static var memoryFile: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("memories.json")
    }

    private func saveMemories() {
        try? JSONEncoder().encode(memories).write(to: Self.memoryFile, options: [.atomic, .completeFileProtection])
        publishWidgets()
    }

    private static func loadMemories() -> [Memory] {
        guard let data = try? Data(contentsOf: memoryFile) else { return [] }
        return (try? JSONDecoder().decode([Memory].self, from: data)) ?? []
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
        snapshot.actions = []
        snapshot.lastTitle = nil
        snapshot.lastPhase = nil
        publishWidgets()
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
