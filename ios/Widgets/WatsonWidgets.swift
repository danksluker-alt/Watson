import SwiftUI
import WidgetKit

// Widgets that only Watson can show: what it last did, what it did for you today, the one-tap asks it
// picked for you, and what it remembers. (Your agenda is already Apple's Calendar widget.)
// Look and motion follow Coucou's widgets (MIT, THIRD_PARTY_NOTICES.md): a state-coloured tile, a status
// dot, a faded resting orb when there's nothing, the orb popping in on a change, text crossfading.

@main
struct WatsonWidgetsBundle: WidgetBundle {
    var body: some Widget {
        WatsonStatusWidget()
        DoneForYouWidget()
        QuickAsksWidget()
        RememberedWidget()
        WatsonLockWidget()
        WatsonLiveActivity()
    }
}

// MARK: - Timeline

struct SnapshotEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
    /// No App Group: the widgets explain how to fill them instead of showing nothing.
    let shared: Bool
}

struct SnapshotProvider: TimelineProvider {
    func placeholder(in context: Context) -> SnapshotEntry { SnapshotEntry(date: Date(), snapshot: .sample, shared: true) }

    func getSnapshot(in context: Context, completion: @escaping (SnapshotEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : entry(at: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<SnapshotEntry>) -> Void) {
        // The app reloads the widgets after every change; the quick asks also follow the time of day.
        let now = Date()
        completion(Timeline(entries: [entry(at: now)], policy: .after(now.addingTimeInterval(1800))))
    }

    private func entry(at date: Date) -> SnapshotEntry {
        var s = SharedStore.load()
        if s.quickAsks.isEmpty { s.quickAsks = WidgetSnapshot.defaultAsks(now: date) }
        return SnapshotEntry(date: date, snapshot: s, shared: SharedStore.available)
    }
}

extension WidgetSnapshot {
    static var sample: WidgetSnapshot {
        WidgetSnapshot(
            actions: [
                ActionItem(kind: .calendar, title: "Added “Dentist” on Tuesday at 3:00 PM", at: Date().addingTimeInterval(-120), ok: true),
                ActionItem(kind: .reminder, title: "Added 3 reminders to Groceries", at: Date().addingTimeInterval(-3600), ok: true),
                ActionItem(kind: .memory, title: "Remembered: parked on level 3, spot B12", at: Date().addingTimeInterval(-7200), ok: true),
            ],
            quickAsks: defaultAsks(),
            memories: [Memory(text: "Parked on level 3, spot B12", at: Date().addingTimeInterval(-7200))],
            lastPhase: .done,
            lastTitle: "Added “Dentist” on Tuesday at 3:00 PM",
            lastAt: Date().addingTimeInterval(-120))
    }
}

// MARK: - Pieces

/// The orb, or in tinted / Lock Screen rendering a clean ring that takes the system's tint.
struct WidgetOrb: View {
    @Environment(\.widgetRenderingMode) private var renderingMode
    var phase: WatsonPhase? = nil

    var body: some View {
        if renderingMode == .fullColor {
            WatsonOrb(phase: phase)
        } else {
            ZStack {
                Circle().fill(Color.white.opacity(0.35))
                Circle().strokeBorder(Color.white, lineWidth: 2)
                Circle().fill(Color.white).padding(9).opacity(0.9)
            }
            .widgetAccentable()
        }
    }
}

/// The orb with a little pop when its state changes (the old one fades a bit bigger, the new one grows in).
struct PoppingOrb: View {
    var phase: WatsonPhase?
    var key: String

    var body: some View {
        ZStack {
            WidgetOrb(phase: phase)
                .id(key)
                .transition(.orbSwap)
        }
        .animation(.phaseChange, value: key)
    }
}

/// A rounded tile: its colour in full colour, a faint wash when the Home Screen is tinted.
struct Tile: View {
    @Environment(\.widgetRenderingMode) private var renderingMode
    var color: Color

    var body: some View {
        if renderingMode == .fullColor { color } else { Color.white.opacity(0.12) }
    }
}

/// Watson's dark tile, washed with a state's colour from the top corner.
struct WatsonBackground: View {
    var tint: Color = Color(red: 0.45, green: 0.35, blue: 0.95)

    var body: some View {
        LinearGradient(colors: [tint.opacity(0.5), Color(red: 0.05, green: 0.05, blue: 0.09)], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}

// MARK: - Watson (small): what it last did, tap to talk

struct WatsonStatusWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "WatsonStatus", provider: SnapshotProvider()) { entry in
            WatsonStatusView(entry: entry)
                .containerBackground(for: .widget) { WatsonBackground(tint: entry.snapshot.lastPhase?.color ?? Color(red: 0.45, green: 0.35, blue: 0.95)) }
                .widgetURL(URL(string: "watson://listen"))
        }
        .configurationDisplayName("Watson")
        .description("What Watson last did for you. Tap to talk.")
        .supportedFamilies([.systemSmall])
    }
}

struct WatsonStatusView: View {
    let entry: SnapshotEntry

    var body: some View {
        let s = entry.snapshot
        VStack(alignment: .leading, spacing: 4) {
            PoppingOrb(phase: s.lastPhase, key: "\(s.lastPhase?.rawValue ?? "rest")\(s.lastAt?.timeIntervalSince1970 ?? 0)")
                .frame(width: 50, height: 50)
            Spacer(minLength: 0)
            if let title = s.lastTitle, let at = s.lastAt {
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(3)
                    .contentTransition(.interpolate)
                HStack(spacing: 4) {
                    Circle().fill(s.lastPhase?.color ?? .white).frame(width: 6, height: 6)
                    Text(at, style: .relative)
                    Text("ago")
                }
                .font(.caption2)
                .opacity(0.7)
            } else {
                Text("Ask Watson").font(.headline)
                Text("Tap to talk").font(.caption).opacity(0.7)
            }
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// MARK: - Done for you (medium): today's actions

struct DoneForYouWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DoneForYou", provider: SnapshotProvider()) { entry in
            DoneForYouView(entry: entry)
                .containerBackground(for: .widget) { Color(red: 0.07, green: 0.07, blue: 0.1) }
                .widgetURL(URL(string: "watson://open"))
        }
        .configurationDisplayName("Done for you")
        .description("What Watson did for you today: events, reminders, things remembered.")
        .supportedFamilies([.systemMedium])
    }
}

struct DoneForYouView: View {
    let entry: SnapshotEntry

    var body: some View {
        let today = entry.snapshot.today(now: entry.date)
        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 6) {
                WidgetOrb(phase: nil).frame(width: 16, height: 16)
                Text("Done for you").font(.caption.weight(.semibold))
                Spacer()
                if !today.isEmpty {
                    Text("\(today.count) today")
                        .font(.caption2.weight(.semibold))
                        .opacity(0.6)
                        .contentTransition(.numericText())
                }
            }
            if today.isEmpty {
                HStack(spacing: 12) {
                    WidgetOrb(phase: nil).frame(width: 40, height: 40).opacity(0.25)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Nothing yet today").font(.subheadline.weight(.semibold))
                        Text("Ask Watson to add an event, a reminder, or to remember something.")
                            .font(.caption).opacity(0.6).lineLimit(2)
                    }
                }
                .frame(maxHeight: .infinity)
            } else {
                ForEach(today.prefix(3)) { a in ActionRow(item: a) }
                Spacer(minLength: 0)
            }
        }
        .foregroundStyle(.white)
    }
}

struct ActionRow: View {
    let item: ActionItem

    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: item.kind.symbol)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 26, height: 26)
                .background { Tile(color: item.kind.color.opacity(0.85)).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous)) }
            Text(item.title)
                .font(.subheadline.weight(.medium))
                .lineLimit(1)
                .contentTransition(.interpolate)
            Spacer(minLength: 4)
            if item.ok {
                Text(item.at, style: .relative).font(.caption2).opacity(0.5).frame(maxWidth: 54, alignment: .trailing)
            } else {
                Image(systemName: "exclamationmark.circle.fill").foregroundStyle(WatsonPhase.error.color).font(.caption)
            }
        }
        .transition(.asymmetric(insertion: .move(edge: .top).combined(with: .opacity), removal: .opacity))
    }
}

// MARK: - Quick asks (medium): four one-tap requests

struct QuickAsksWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "QuickAsks", provider: SnapshotProvider()) { entry in
            QuickAsksView(entry: entry)
                .containerBackground(for: .widget) { Color(red: 0.07, green: 0.07, blue: 0.1) }
        }
        .configurationDisplayName("Quick asks")
        .description("One tap and Watson answers: what you ask most, and what fits the time of day.")
        .supportedFamilies([.systemMedium])
    }
}

struct QuickAsksView: View {
    let entry: SnapshotEntry

    var body: some View {
        let asks = Array(entry.snapshot.quickAsks.prefix(4))
        Grid(horizontalSpacing: 8, verticalSpacing: 8) {
            GridRow {
                tile(asks, 0)
                tile(asks, 1)
            }
            GridRow {
                tile(asks, 2)
                tile(asks, 3)
            }
        }
    }

    @ViewBuilder private func tile(_ asks: [QuickAsk], _ i: Int) -> some View {
        if asks.indices.contains(i) {
            let ask = asks[i]
            Link(destination: ask.url) { AskTile(ask: ask) }
        } else {
            Link(destination: URL(string: "watson://listen")!) {
                AskTile(ask: QuickAsk(title: "Talk", query: "", symbol: "waveform", hue: 0.66))
            }
        }
    }
}

struct AskTile: View {
    let ask: QuickAsk

    var body: some View {
        let color = Color(hue: ask.hue, saturation: 0.62, brightness: 0.95)
        HStack(spacing: 8) {
            Image(systemName: ask.symbol)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(color)
                .widgetAccentable()
            Text(ask.title)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
                .lineLimit(2)
                .minimumScaleFactor(0.85)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 10)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background { Tile(color: Color(hue: ask.hue, saturation: 0.55, brightness: 0.32)).clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous)) }
        .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(color.opacity(0.35), lineWidth: 1) }
    }
}

// MARK: - Remembered (small): what you asked Watson to remember

struct RememberedWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "Remembered", provider: SnapshotProvider()) { entry in
            RememberedView(entry: entry)
                .containerBackground(for: .widget) { WatsonBackground(tint: Color(red: 0.62, green: 0.45, blue: 1.0)) }
                .widgetURL(URL(string: "watson://open"))
        }
        .configurationDisplayName("Remembered")
        .description("What you asked Watson to remember, like where you parked.")
        .supportedFamilies([.systemSmall])
    }
}

struct RememberedView: View {
    let entry: SnapshotEntry

    var body: some View {
        let latest = entry.snapshot.memories.first
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: "brain").font(.caption.weight(.semibold))
                Text("Remembered").font(.caption.weight(.semibold))
                Spacer()
                if entry.snapshot.memories.count > 1 {
                    Text("+\(entry.snapshot.memories.count - 1)").font(.caption2.weight(.semibold)).opacity(0.6)
                }
            }
            .opacity(0.85)
            Spacer(minLength: 0)
            if let latest {
                Text(latest.text)
                    .font(.headline)
                    .lineLimit(4)
                    .minimumScaleFactor(0.8)
                    .contentTransition(.interpolate)
                Text(latest.at, style: .relative).font(.caption2).opacity(0.6)
            } else {
                Text("Say “Watson, remember I parked on level 3.”").font(.subheadline.weight(.medium)).opacity(0.8)
            }
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

// MARK: - Lock Screen

struct WatsonLockWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "WatsonLock", provider: SnapshotProvider()) { entry in
            WatsonLockView(entry: entry)
                .containerBackground(for: .widget) { Color.clear }
                .widgetURL(URL(string: "watson://listen"))
        }
        .configurationDisplayName("Watson")
        .description("Tap to talk; what Watson remembers or last did.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct WatsonLockView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SnapshotEntry

    var body: some View {
        let s = entry.snapshot
        switch family {
        case .accessoryRectangular:
            HStack(spacing: 8) {
                WidgetOrb(phase: nil).frame(width: 28, height: 28)
                VStack(alignment: .leading, spacing: 1) {
                    if let memory = s.memories.first {
                        Text("Remembered").font(.caption2.weight(.semibold)).opacity(0.8)
                        Text(memory.text).font(.subheadline.weight(.semibold)).lineLimit(2)
                    } else if let title = s.lastTitle {
                        Text("Watson").font(.caption2.weight(.semibold)).opacity(0.8)
                        Text(title).font(.subheadline.weight(.semibold)).lineLimit(2)
                    } else {
                        Text("Ask Watson").font(.headline)
                        Text("Tap to talk").font(.caption)
                    }
                }
            }
            .widgetAccentable()
        case .accessoryInline:
            Text(s.memories.first.map { "Watson · \($0.text)" } ?? s.lastTitle.map { "Watson · \($0)" } ?? "Ask Watson")
        default:
            ZStack {
                AccessoryWidgetBackground()
                WidgetOrb(phase: nil).padding(10)
            }
        }
    }
}
