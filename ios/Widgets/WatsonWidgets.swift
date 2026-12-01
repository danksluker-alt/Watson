import EventKit
import SwiftUI
import WidgetKit

// Home Screen and Lock Screen widgets. Tapping any of them opens Watson listening (watson://listen).
// They show what's next on your calendar when Watson may read it (no shared storage needed).

@main
struct WatsonWidgetsBundle: WidgetBundle {
    var body: some Widget {
        AskWatsonWidget()
        WatsonLockWidget()
        WatsonLiveActivity()
    }
}

struct NextEvent: Hashable {
    var title: String
    var start: Date
    var allDay: Bool
}

struct WatsonEntry: TimelineEntry {
    let date: Date
    let events: [NextEvent]
    let calendarAllowed: Bool
}

struct WatsonProvider: TimelineProvider {
    func placeholder(in context: Context) -> WatsonEntry {
        WatsonEntry(date: Date(), events: [NextEvent(title: "Lunch with Sam", start: Date().addingTimeInterval(5400), allDay: false)], calendarAllowed: true)
    }

    func getSnapshot(in context: Context, completion: @escaping (WatsonEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : entry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WatsonEntry>) -> Void) {
        let now = entry()
        // Refresh when the next event starts, or in 30 minutes, whichever is sooner.
        let next = min(now.events.first?.start ?? Date().addingTimeInterval(1800), Date().addingTimeInterval(1800))
        completion(Timeline(entries: [now], policy: .after(max(next, Date().addingTimeInterval(300)))))
    }

    private func entry() -> WatsonEntry {
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
            return WatsonEntry(date: Date(), events: [], calendarAllowed: false)
        }
        let store = EKEventStore()
        let start = Date()
        let end = Calendar.current.date(byAdding: .day, value: 2, to: Calendar.current.startOfDay(for: start))!
        let events = store.events(matching: store.predicateForEvents(withStart: start, end: end, calendars: nil))
            .filter { !$0.isAllDay || Calendar.current.isDateInToday($0.startDate) }
            .sorted { $0.startDate < $1.startDate }
            .prefix(3)
            .map { NextEvent(title: $0.title ?? "Untitled", start: $0.startDate, allDay: $0.isAllDay) }
        return WatsonEntry(date: Date(), events: Array(events), calendarAllowed: true)
    }
}

struct AskWatsonWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "AskWatson", provider: WatsonProvider()) { entry in
            AskWatsonView(entry: entry)
                .containerBackground(for: .widget) {
                    ZStack {
                        Color(red: 0.05, green: 0.05, blue: 0.09)
                        RadialGradient(colors: [Color(red: 0.4, green: 0.3, blue: 0.85).opacity(0.45), .clear], center: .bottomLeading, startRadius: 4, endRadius: 220)
                    }
                }
                .widgetURL(URL(string: "watson://listen"))
        }
        .configurationDisplayName("Ask Watson")
        .description("Tap to talk. Shows what's next on your calendar.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct AskWatsonView: View {
    @Environment(\.widgetFamily) private var family
    let entry: WatsonEntry

    var body: some View {
        if family == .systemMedium {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 8) {
                    WatsonOrb().frame(width: 54, height: 54)
                    Spacer(minLength: 0)
                    Text("Ask Watson").font(.headline).foregroundStyle(.white)
                    Text("Tap to talk").font(.caption).foregroundStyle(.white.opacity(0.6))
                }
                VStack(alignment: .leading, spacing: 8) {
                    Text("UP NEXT").font(.caption2.weight(.semibold)).foregroundStyle(.white.opacity(0.55))
                    if entry.events.isEmpty {
                        Text(entry.calendarAllowed ? "Nothing else today" : "Open Watson and ask about your day to show your calendar here")
                            .font(.subheadline).foregroundStyle(.white.opacity(0.75))
                    } else {
                        // Two fit the medium widget's height.
                        ForEach(Array(entry.events.prefix(2)), id: \.self) { e in EventRow(event: e) }
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                WatsonOrb().frame(width: 46, height: 46)
                Spacer(minLength: 0)
                if let e = entry.events.first {
                    Text(e.title).font(.subheadline.weight(.semibold)).foregroundStyle(.white).lineLimit(2)
                    Text(when(e)).font(.caption).foregroundStyle(.white.opacity(0.65))
                } else {
                    Text("Ask Watson").font(.headline).foregroundStyle(.white)
                    Text("Tap to talk").font(.caption).foregroundStyle(.white.opacity(0.6))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct EventRow: View {
    let event: NextEvent

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Capsule().fill(Color(red: 0.62, green: 0.45, blue: 1.0)).frame(width: 3, height: 26)
            VStack(alignment: .leading, spacing: 1) {
                Text(event.title).font(.subheadline.weight(.semibold)).foregroundStyle(.white).lineLimit(1)
                Text(when(event)).font(.caption).foregroundStyle(.white.opacity(0.6))
            }
        }
    }
}

func when(_ e: NextEvent) -> String {
    let cal = Calendar.current
    let f = DateFormatter()
    f.dateFormat = "h:mm a"
    let day = cal.isDateInToday(e.start) ? "" : cal.isDateInTomorrow(e.start) ? "Tomorrow " : ""
    return e.allDay ? "\(day.isEmpty ? "Today" : day)all day" : "\(day)\(f.string(from: e.start))"
}

/// Lock Screen: the orb in a circle (tap to talk), or the next event beside it.
struct WatsonLockWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "WatsonLock", provider: WatsonProvider()) { entry in
            WatsonLockView(entry: entry)
                .containerBackground(for: .widget) { Color.clear }
                .widgetURL(URL(string: "watson://listen"))
        }
        .configurationDisplayName("Watson")
        .description("Tap to talk to Watson.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular])
    }
}

struct WatsonLockView: View {
    @Environment(\.widgetFamily) private var family
    let entry: WatsonEntry

    var body: some View {
        if family == .accessoryRectangular {
            HStack(spacing: 8) {
                Image(systemName: "waveform.circle.fill").font(.title2)
                VStack(alignment: .leading, spacing: 1) {
                    if let e = entry.events.first {
                        Text(e.title).font(.headline).lineLimit(1)
                        Text(when(e)).font(.caption)
                    } else {
                        Text("Ask Watson").font(.headline)
                        Text("Tap to talk").font(.caption)
                    }
                }
            }
            .widgetAccentable()
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: "waveform").font(.title3.weight(.semibold))
            }
            .widgetAccentable()
        }
    }
}
