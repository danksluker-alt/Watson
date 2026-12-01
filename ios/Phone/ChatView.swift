import SwiftUI
import UIKit

// The one screen, made to look like the Mac app: Watson's black island at the top (the particle orb and
// what's going on, with the Mac's coloured light glowing under it), one long conversation in the
// dashboard's bubbles, and the talk button as the Mac's resting circle. Colours, light and motion come
// from WatsonDesign (design/watson-design.json), shared with the Mac.

struct ChatView: View {
    @EnvironmentObject var model: WatsonModel
    @State private var draft = ""
    @State private var showSettings = false
    @FocusState private var typing: Bool

    var body: some View {
        ZStack(alignment: .bottom) {
            Backdrop()
            VStack(spacing: 0) {
                topBar
                if model.messages.isEmpty && model.phase == .idle {
                    EmptyState(hasKey: model.hasKey) { showSettings = true }
                } else {
                    conversation
                }
            }
            bottomBar
        }
        .sheet(isPresented: $showSettings) { SettingsView().environmentObject(model) }
        .tint(WatsonDesign.Accent.standard)
    }

    /// What the island glows with right now (the Mac's light modes).
    private var light: WatsonDesign.LightMode? {
        switch model.phase {
        case .idle: return nil
        case .listening: return WatsonDesign.LightModes.listening
        case .thinking: return model.step == nil ? WatsonDesign.LightModes.thinking : WatsonDesign.LightModes.working
        case .speaking: return WatsonDesign.LightModes.speaking
        }
    }

    private var orbPhase: WatsonPhase? {
        switch model.phase {
        case .idle: return nil
        case .listening: return .listening
        case .thinking: return model.step == nil ? .thinking : .working
        case .speaking: return .done
        }
    }

    private var islandText: String {
        switch model.phase {
        case .idle: return "Watson"
        case .listening: return "Listening"
        case .thinking: return model.step ?? "Thinking"
        case .speaking: return "Watson"
        }
    }

    // MARK: Top: the island between two round buttons

    private var topBar: some View {
        HStack(spacing: 10) {
            RoundButton(symbol: model.muted ? "speaker.slash.fill" : "speaker.wave.2.fill", label: model.muted ? "Unmute Watson" : "Mute Watson") {
                model.muted.toggle()
            }
            Spacer(minLength: 0)
            Island(text: islandText, phase: orbPhase, light: light, level: model.level)
                .onTapGesture { model.tapOrb() }
            Spacer(minLength: 0)
            RoundButton(symbol: "gearshape.fill", label: "Settings") { showSettings = true }
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 14)
        .zIndex(1)
    }

    // MARK: The conversation

    private var conversation: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    ForEach(groups) { group in
                        Text(group.day.uppercased())
                            .font(.caption2.weight(.semibold))
                            .tracking(0.6)
                            .foregroundStyle(Color(hex: 0xebebf5, alpha: WatsonDesign.Surface.label3Alpha))
                            .frame(maxWidth: .infinity)
                            .padding(.top, 14)
                            .padding(.bottom, 2)
                        ForEach(group.messages) { m in Bubble(message: m) }
                    }
                    if model.phase == .thinking {
                        ThinkingBubble(step: model.step)
                    }
                    Color.clear.frame(height: 150).id("bottom")
                }
                .padding(.horizontal, 16)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: model.messages.count) { _, _ in withAnimation(WatsonDesign.Motion.grow) { proxy.scrollTo("bottom") } }
            .onChange(of: model.phase) { _, _ in withAnimation(WatsonDesign.Motion.grow) { proxy.scrollTo("bottom") } }
            .onAppear { proxy.scrollTo("bottom") }
        }
    }

    private var groups: [DayGroup] {
        let cal = Calendar.current
        let f = DateFormatter()
        f.dateFormat = "EEEE, MMM d"
        var out: [DayGroup] = []
        for m in model.messages {
            let day = cal.isDateInToday(m.at) ? "Today" : cal.isDateInYesterday(m.at) ? "Yesterday" : f.string(from: m.at)
            if out.last?.day == day { out[out.count - 1].messages.append(m) } else { out.append(DayGroup(day: day, messages: [m])) }
        }
        return out
    }

    // MARK: Bottom: your words while listening, the box, the talk circle

    private var bottomBar: some View {
        VStack(spacing: 14) {
            if model.phase == .listening {
                Text(model.heard.isEmpty ? "Listening…" : model.heard)
                    .font(.title3.weight(.medium))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(model.heard.isEmpty ? Color(hex: 0xebebf5, alpha: WatsonDesign.Surface.label2Alpha) : WatsonDesign.Surface.label)
                    .padding(.horizontal, 24)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
                    .contentTransition(.interpolate)
                    .animation(.snappy, value: model.heard)
            }
            HStack(spacing: 12) {
                TextField("Ask Watson", text: $draft, axis: .vertical)
                    .lineLimit(1...4)
                    .focused($typing)
                    .submitLabel(.send)
                    .onSubmit(send)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 13)
                    .background(
                        RoundedRectangle(cornerRadius: 23, style: .continuous)
                            .fill(Color.white.opacity(WatsonDesign.Surface.cardAlpha))
                            .overlay(RoundedRectangle(cornerRadius: 23, style: .continuous).strokeBorder(Color.white.opacity(WatsonDesign.Surface.hairlineAlpha), lineWidth: 0.5))
                    )
                if !draft.trimmingCharacters(in: .whitespaces).isEmpty {
                    Button(action: send) {
                        Image(systemName: "arrow.up")
                            .font(.headline)
                            .frame(width: 46, height: 46)
                            .background(Circle().fill(WatsonDesign.Accent.standard))
                            .foregroundStyle(.white)
                    }
                    .accessibilityLabel("Send")
                    .transition(.scale.combined(with: .opacity))
                } else {
                    TalkCircle(phase: orbPhase, light: light, level: model.level) { model.tapOrb() }
                        .transition(.scale.combined(with: .opacity))
                }
            }
            .animation(WatsonDesign.Motion.grow, value: draft.isEmpty)
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
        }
        .padding(.top, 10)
        .background(
            LinearGradient(colors: [.clear, WatsonDesign.Surface.background.opacity(0.92)], startPoint: .top, endPoint: .center)
                .ignoresSafeArea()
        )
        .animation(WatsonDesign.Motion.grow, value: model.phase)
    }

    private func send() {
        let text = draft
        draft = ""
        typing = false
        model.ask(text)
    }
}

// MARK: - The island

/// The Mac's island: a black capsule with the particle orb and a few words, the state's light glowing
/// under it. It grows with its words like the Mac's (a lively spring opening, a soft one closing).
struct Island: View {
    let text: String
    let phase: WatsonPhase?
    let light: WatsonDesign.LightMode?
    var level: Double = 0

    var body: some View {
        HStack(spacing: 9) {
            LiveOrb(phase: phase, level: level)
                .frame(width: 24, height: 24)
            Text(text)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(WatsonDesign.Surface.label)
                .lineLimit(1)
                .contentTransition(.interpolate)
        }
        .padding(.leading, 8)
        .padding(.trailing, 16)
        .frame(height: 40)
        .background(
            Capsule(style: .continuous)
                .fill(WatsonDesign.Surface.island)
                .overlay(Capsule(style: .continuous).strokeBorder(Color.white.opacity(0.07), lineWidth: 0.5))
                .shadow(color: .black.opacity(0.3), radius: 15, y: 10)
        )
        .background(IslandLight(mode: light, level: level))
        .animation(WatsonDesign.Motion.grow, value: text)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Watson: \(text)")
        .accessibilityAddTraits(.isButton)
    }
}

/// The Mac's light, drawn the same way: soft colour bleeding out from under the island (blue, violet,
/// pink and teal drifting while it listens), a halo around it, or a coloured rim (amber waiting for you,
/// mint done, red error). Nothing moves at rest.
struct IslandLight: View {
    let mode: WatsonDesign.LightMode?
    var level: Double = 0

    var body: some View {
        TimelineView(.animation(paused: mode == nil)) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            ZStack {
                if let mode {
                    if let halo = mode.halo {
                        Capsule(style: .continuous)
                            .fill(halo.opacity(0.55))
                            .blur(radius: 18)
                            .padding(-10)
                            .opacity(0.45 + 0.15 * sin(t * 2 * .pi / WatsonDesign.Light.breatheDuration))
                    }
                    if !mode.bleed.isEmpty {
                        // The bleed under the island: one soft blob per colour, drifting side to side.
                        GeometryReader { geo in
                            let w = geo.size.width
                            ForEach(Array(mode.bleed.enumerated()), id: \.offset) { i, color in
                                let drift = sin(t * 2 * .pi / WatsonDesign.Light.driftDuration + Double(i) * 1.7) * w * 0.08
                                Ellipse()
                                    .fill(color.opacity(0.75))
                                    .frame(width: w * 0.55, height: 26 + 22 * min(1, level))
                                    .position(x: w * (0.2 + 0.2 * Double(i)) + drift, y: geo.size.height + 6)
                            }
                        }
                        .blur(radius: 14)
                    }
                    if let rim = mode.rim {
                        Capsule(style: .continuous)
                            .strokeBorder(rim, lineWidth: 1.5)
                            .shadow(color: rim.opacity(0.8), radius: 8)
                            .opacity(0.9)
                    }
                    if let edge = mode.edge {
                        // Thinking: a highlight travelling along the lower edge.
                        GeometryReader { geo in
                            let p = (t / WatsonDesign.Light.travelDuration).truncatingRemainder(dividingBy: 1)
                            Capsule()
                                .fill(LinearGradient(colors: [edge.opacity(0), edge, edge.opacity(0)], startPoint: .leading, endPoint: .trailing))
                                .frame(width: geo.size.width * 0.4, height: 2)
                                .position(x: geo.size.width * (-0.2 + 1.4 * (0.5 - 0.5 * cos(p * 2 * .pi))), y: geo.size.height - 1)
                                .blur(radius: 1)
                        }
                    }
                }
            }
        }
        .allowsHitTesting(false)
        .animation(.easeOut(duration: WatsonDesign.Light.crossfadeDuration), value: mode?.rim)
    }
}

/// The talk button: the Mac's resting circle (black, the orb inside), glowing like the island.
struct TalkCircle: View {
    let phase: WatsonPhase?
    let light: WatsonDesign.LightMode?
    var level: Double = 0
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack {
                Circle()
                    .fill(WatsonDesign.Surface.island)
                    .overlay(Circle().strokeBorder(Color.white.opacity(0.09), lineWidth: 0.5))
                LiveOrb(phase: phase, level: level)
                    .padding(9)
            }
            .frame(width: 58, height: 58)
            .background(IslandLight(mode: light, level: level).clipShape(Circle().inset(by: -30)))
            .shadow(color: .black.opacity(0.35), radius: 12, y: 8)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(phase == nil ? "Talk to Watson" : phase == .listening ? "Stop listening and send" : "Stop")
    }
}

/// A small round button beside the island (like the Mac pill's hover shortcuts).
struct RoundButton: View {
    let symbol: String
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Color(hex: 0xebebf5, alpha: 0.75))
                .frame(width: 36, height: 36)
                .background(Circle().fill(WatsonDesign.Surface.island).overlay(Circle().strokeBorder(Color.white.opacity(0.08), lineWidth: 0.5)))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

// MARK: - Conversation pieces

struct DayGroup: Identifiable {
    var day: String
    var messages: [ChatMessage]
    var id: String { day }
}

/// The dashboard's bubbles: yours in the accent colour, Watson's on the Mac's dark panel.
struct Bubble: View {
    let message: ChatMessage

    var body: some View {
        HStack {
            if message.role == .user { Spacer(minLength: 56) }
            Text(message.text)
                .font(.body)
                .textSelection(.enabled)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .foregroundStyle(message.role == .user ? Color.white : message.failed ? WatsonDesign.Light.red : WatsonDesign.Surface.label)
                .background {
                    if message.role == .user {
                        RoundedRectangle(cornerRadius: WatsonDesign.Shape.bubbleRadius, style: .continuous)
                            .fill(WatsonDesign.Accent.standard)
                    } else {
                        PanelShape(radius: WatsonDesign.Shape.bubbleRadius)
                    }
                }
                .contextMenu {
                    Button { UIPasteboard.general.string = message.text } label: { Label("Copy", systemImage: "doc.on.doc") }
                }
            if message.role == .watson { Spacer(minLength: 56) }
        }
        .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .opacity))
    }
}

/// The Mac's panel: dark, a little lighter at the top, a hairline edge and a lit top line.
struct PanelShape: View {
    var radius: CGFloat = WatsonDesign.Shape.panelRadius

    var body: some View {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
            .fill(LinearGradient(stops: [
                .init(color: WatsonDesign.Surface.panelTop, location: 0),
                .init(color: WatsonDesign.Surface.panelMid, location: 0.38),
                .init(color: WatsonDesign.Surface.panelBottom, location: 1),
            ], startPoint: .top, endPoint: .bottom))
            .overlay(
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .strokeBorder(LinearGradient(colors: [Color.white.opacity(0.16), Color.white.opacity(WatsonDesign.Surface.hairlineAlpha)], startPoint: .top, endPoint: .bottom), lineWidth: 0.5)
            )
    }
}

struct ThinkingBubble: View {
    let step: String?

    var body: some View {
        HStack(spacing: 9) {
            WaitingDots()
            Text(step.map { "\($0)…" } ?? "Thinking…")
                .font(.subheadline)
                .foregroundStyle(Color(hex: 0xebebf5, alpha: WatsonDesign.Surface.label2Alpha))
                .contentTransition(.interpolate)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(PanelShape(radius: WatsonDesign.Shape.bubbleRadius))
        .animation(.snappy, value: step)
    }
}

/// Three dots rising in turn, in the thinking light's violet.
struct WaitingDots: View {
    var body: some View {
        TimelineView(.animation) { context in
            let t = context.date.timeIntervalSinceReferenceDate
            HStack(spacing: 4) {
                ForEach(0..<3, id: \.self) { i in
                    Circle()
                        .fill(WatsonDesign.Light.violet)
                        .frame(width: 6, height: 6)
                        .offset(y: -3 * max(0, sin(t * 5 - Double(i) * 0.7)))
                        .opacity(0.55 + 0.45 * max(0, sin(t * 5 - Double(i) * 0.7)))
                }
            }
        }
    }
}

struct EmptyState: View {
    let hasKey: Bool
    let openSettings: () -> Void

    var body: some View {
        VStack(spacing: 18) {
            LiveOrb()
                .frame(width: 130, height: 130)
            Text("Tap the orb and talk")
                .font(.title2.weight(.semibold))
                .foregroundStyle(WatsonDesign.Surface.label)
            Text("Ask about your day, add an event or a reminder, or tell Watson something to remember.")
                .font(.subheadline)
                .foregroundStyle(Color(hex: 0xebebf5, alpha: WatsonDesign.Surface.label2Alpha))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)
            if !hasKey {
                Button("Add your Claude API key", action: openSettings)
                    .buttonStyle(.borderedProminent)
                    .padding(.top, 6)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(.bottom, 120)
    }
}

/// The Mac's dark backdrop with a faint violet glow from below.
struct Backdrop: View {
    var body: some View {
        ZStack {
            WatsonDesign.Surface.background
            RadialGradient(colors: [WatsonDesign.Light.violet.opacity(0.28), .clear], center: .bottom, startRadius: 10, endRadius: 480)
        }
        .ignoresSafeArea()
    }
}
