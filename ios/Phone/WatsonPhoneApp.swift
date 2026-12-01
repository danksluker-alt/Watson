import AppIntents
import SwiftUI
import UIKit

@main
struct WatsonPhoneApp: App {
    @ObservedObject private var model = WatsonModel.shared
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            ChatView()
                .environmentObject(model)
                .preferredColorScheme(.dark)
                .onOpenURL { model.open($0) }
                .onChange(of: scenePhase) { _, phase in
                    // "Ask Watson" from Siri, Shortcuts or the Action button opens the app listening.
                    if phase == .active, AskWatsonIntent.pending {
                        AskWatsonIntent.pending = false
                        Task { await model.listen() }
                    }
                }
        }
    }
}

/// "Ask Watson": opens Watson listening. Shows up in Shortcuts and Siri, and can go on the Action button.
struct AskWatsonIntent: AppIntent {
    static var title: LocalizedStringResource = "Ask Watson"
    static var description = IntentDescription("Opens Watson, ready to listen.")
    static var openAppWhenRun = true
    @MainActor static var pending = false

    @MainActor
    func perform() async throws -> some IntentResult {
        AskWatsonIntent.pending = true
        // Already open and in front: listen right away.
        if UIApplication.shared.applicationState == .active {
            AskWatsonIntent.pending = false
            await WatsonModel.shared.listen()
        }
        return .result()
    }
}

struct WatsonShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: AskWatsonIntent(), phrases: ["Ask \(.applicationName)", "Talk to \(.applicationName)"], shortTitle: "Ask Watson", systemImageName: "waveform")
    }
}
