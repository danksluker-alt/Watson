import ActivityKit
import SwiftUI

// What Watson is doing, shared by the app (which starts and updates the Live Activity) and the widget
// extension (which draws it in the Dynamic Island and on the Lock Screen).
//
// The phase colours match the Mac app's light: blue listening, violet thinking, amber waiting for you,
// green done, red error.

enum WatsonPhase: String, Codable, Hashable {
    case listening
    case thinking
    case working
    case waiting
    case done
    case error

    var color: Color {
        switch self {
        case .listening: return Color(red: 0.25, green: 0.62, blue: 1.0)
        case .thinking: return Color(red: 0.62, green: 0.45, blue: 1.0)
        case .working: return Color(red: 0.40, green: 0.70, blue: 1.0)
        case .waiting: return .orange
        case .done: return Color(red: 0.27, green: 0.85, blue: 0.55)
        case .error: return Color(red: 1.0, green: 0.36, blue: 0.40)
        }
    }

    /// One short word next to the camera: what's going on, never a sentence.
    var word: String {
        switch self {
        case .listening: return "Listening"
        case .thinking: return "Thinking"
        case .working: return "Working"
        case .waiting: return "OK?"
        case .done: return "Done"
        case .error: return "Error"
        }
    }

    var isActive: Bool { self != .done && self != .error }
}

struct WatsonActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var phase: WatsonPhase
        /// What's happening now: "Checking your calendar", or the start of the answer once done.
        var title: String
        /// Your request, shown under the title.
        var detail: String
        var startedAt: Date
    }
}

extension Animation {
    /// Phase changes: a soft spring, inside the time iOS gives a Live Activity update.
    static var phaseChange: Animation { .spring(duration: 0.6, bounce: 0.3) }
}

extension AnyTransition {
    /// The old orb fades out a little bigger, the new one grows in.
    static var orbSwap: AnyTransition {
        .asymmetric(insertion: .scale(scale: 0.6).combined(with: .opacity),
                    removal: .scale(scale: 1.15).combined(with: .opacity))
    }
}
