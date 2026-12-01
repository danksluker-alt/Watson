import ActivityKit
import SwiftUI

// What Watson is doing, shared by the app (which starts and updates the Live Activity) and the widget
// extension (which draws it in the Dynamic Island and on the Lock Screen).
//
// The phase colours are the Mac app's light colours (design/watson-design.json): blue listening, violet
// thinking, amber waiting for you, mint done, red error.

enum WatsonPhase: String, Codable, Hashable {
    case listening
    case thinking
    case working
    case waiting
    case done
    case error

    /// The state's light colour, the same as the Mac's island light (WatsonDesign, from design/watson-design.json).
    var color: Color {
        switch self {
        case .listening: return WatsonDesign.Light.blue
        case .thinking: return WatsonDesign.Light.violet
        case .working: return WatsonDesign.Light.ice
        case .waiting: return WatsonDesign.Light.amber
        case .done: return WatsonDesign.Light.mint
        case .error: return WatsonDesign.Light.red
        }
    }

    /// The glow under the island for this state (the Mac's light modes).
    var light: WatsonDesign.LightMode {
        switch self {
        case .listening: return WatsonDesign.LightModes.listening
        case .thinking: return WatsonDesign.LightModes.thinking
        case .working: return WatsonDesign.LightModes.working
        case .waiting: return WatsonDesign.LightModes.approve
        case .done: return WatsonDesign.LightModes.done
        case .error: return WatsonDesign.LightModes.error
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
