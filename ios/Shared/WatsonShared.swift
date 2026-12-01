import Foundation
import SwiftUI

// What the app tells its widgets: what Watson did for you today, the one-tap asks it picked for you, what
// it remembers, and how its last request went. Saved as one small JSON file in the App Group both share.
// Without the App Group (it couldn't be signed), the widgets show their defaults instead.

enum ActionKind: String, Codable, Hashable {
    case calendar, reminder, contact, memory, answer

    var symbol: String {
        switch self {
        case .calendar: return "calendar"
        case .reminder: return "checklist"
        case .contact: return "person.crop.circle"
        case .memory: return "brain"
        case .answer: return "text.bubble"
        }
    }

    /// Each kind's colour, from Watson's shared light colours (design/watson-design.json).
    var color: Color {
        switch self {
        case .calendar: return WatsonDesign.Light.red
        case .reminder: return WatsonDesign.Light.amber
        case .contact: return WatsonDesign.Light.ice
        case .memory: return WatsonDesign.Light.violet
        case .answer: return WatsonDesign.Light.blue
        }
    }
}

/// One thing Watson did for you ("Added “Dentist”").
struct ActionItem: Codable, Hashable, Identifiable {
    var id = UUID()
    var kind: ActionKind
    var title: String
    var at: Date
    var ok: Bool
}

/// A one-tap request on the Quick asks widget.
struct QuickAsk: Codable, Hashable, Identifiable {
    var title: String
    var query: String
    var symbol: String
    /// The tile's colour, as a hue (0…1).
    var hue: Double
    var id: String { query }

    var url: URL {
        var c = URLComponents()
        c.scheme = "watson"
        c.host = "ask"
        c.queryItems = [URLQueryItem(name: "q", value: query)]
        return c.url ?? URL(string: "watson://listen")!
    }
}

/// Something the user asked Watson to remember ("I parked on level 3, spot B12").
struct Memory: Codable, Hashable, Identifiable {
    var id = UUID()
    var text: String
    var at: Date
}

struct WidgetSnapshot: Codable, Hashable {
    var actions: [ActionItem] = []
    var quickAsks: [QuickAsk] = []
    var memories: [Memory] = []
    var lastPhase: WatsonPhase?
    var lastTitle: String?
    var lastAt: Date?

    /// Today's actions, newest first.
    func today(now: Date = Date()) -> [ActionItem] {
        actions.filter { Calendar.current.isDate($0.at, inSameDayAs: now) }.sorted { $0.at > $1.at }
    }

    /// Asks for this time of day, when Watson has nothing better (or no App Group).
    static func defaultAsks(now: Date = Date()) -> [QuickAsk] {
        let hour = Calendar.current.component(.hour, from: now)
        let first: QuickAsk = hour < 11
            ? QuickAsk(title: "Brief me", query: "Brief me on today: my calendar and reminders", symbol: "sun.max.fill", hue: 0.11)
            : hour < 17
                ? QuickAsk(title: "What's next", query: "What's next on my calendar today?", symbol: "clock.fill", hue: 0.58)
                : QuickAsk(title: "Plan tomorrow", query: "What do I have tomorrow, and what should I get ready tonight?", symbol: "moon.stars.fill", hue: 0.72)
        return [
            first,
            QuickAsk(title: "This week", query: "What's left on my calendar this week?", symbol: "calendar", hue: 0.0),
            QuickAsk(title: "To-dos", query: "What's on my reminders?", symbol: "checklist", hue: 0.08),
            QuickAsk(title: "Remember", query: "What have I asked you to remember?", symbol: "brain", hue: 0.75),
        ]
    }
}

enum SharedStore {
    static let group = "group.app.watsonvoice.phone"

    private static var file: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?.appendingPathComponent("widgets.json")
    }

    static var available: Bool { file != nil }

    static func load() -> WidgetSnapshot {
        guard let file, let data = try? Data(contentsOf: file) else { return WidgetSnapshot() }
        return (try? JSONDecoder().decode(WidgetSnapshot.self, from: data)) ?? WidgetSnapshot()
    }

    static func save(_ snapshot: WidgetSnapshot) {
        guard let file, let data = try? JSONEncoder().encode(snapshot) else { return }
        try? data.write(to: file, options: .atomic)
    }
}
