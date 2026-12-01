import SwiftUI
import UIKit

// The one screen: one long conversation (newest at the bottom, grouped by day), and the orb at the
// bottom to talk. While listening, your words show large above it; while working, what Watson is doing.

struct ChatView: View {
    @EnvironmentObject var model: WatsonModel
    @State private var draft = ""
    @State private var showSettings = false
    @FocusState private var typing: Bool

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottom) {
                Backdrop()
                if model.messages.isEmpty && model.phase == .idle {
                    EmptyState(hasKey: model.hasKey) { showSettings = true }
                } else {
                    conversation
                }
                bottomBar
            }
            .navigationTitle("Watson")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }
                        .accessibilityLabel("Settings")
                }
                ToolbarItem(placement: .topBarLeading) {
                    Button { model.muted.toggle() } label: { Image(systemName: model.muted ? "speaker.slash" : "speaker.wave.2") }
                        .accessibilityLabel(model.muted ? "Unmute Watson" : "Mute Watson")
                }
            }
            .sheet(isPresented: $showSettings) { SettingsView().environmentObject(model) }
        }
        .tint(Color(red: 0.25, green: 0.62, blue: 1.0))
    }

    private var conversation: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    ForEach(groups) { group in
                        Text(group.day.uppercased())
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.top, 14)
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
            .onChange(of: model.messages.count) { _, _ in withAnimation(.snappy) { proxy.scrollTo("bottom") } }
            .onChange(of: model.phase) { _, _ in withAnimation(.snappy) { proxy.scrollTo("bottom") } }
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

    private var bottomBar: some View {
        VStack(spacing: 12) {
            if model.phase == .listening {
                Text(model.heard.isEmpty ? "Listening…" : model.heard)
                    .font(.title3.weight(.medium))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(model.heard.isEmpty ? .secondary : .primary)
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
                    .padding(.vertical, 12)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                if !draft.trimmingCharacters(in: .whitespaces).isEmpty {
                    Button(action: send) {
                        Image(systemName: "arrow.up")
                            .font(.headline)
                            .frame(width: 44, height: 44)
                            .background(Circle().fill(Color.accentColor))
                            .foregroundStyle(.white)
                    }
                    .accessibilityLabel("Send")
                    .transition(.scale.combined(with: .opacity))
                } else {
                    TalkOrb(phase: model.phase) { model.tapOrb() }
                        .frame(width: 56, height: 56)
                        .transition(.scale.combined(with: .opacity))
                }
            }
            .animation(.snappy, value: draft.isEmpty)
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
        }
        .padding(.top, 10)
        .background(
            LinearGradient(colors: [.clear, Color.black.opacity(0.85)], startPoint: .top, endPoint: .center)
                .ignoresSafeArea()
        )
        .animation(.snappy, value: model.phase)
    }

    private func send() {
        let text = draft
        draft = ""
        typing = false
        model.ask(text)
    }
}

struct DayGroup: Identifiable {
    var day: String
    var messages: [ChatMessage]
    var id: String { day }
}

/// The orb as the talk button: breathes while listening, turns while thinking, pulses while speaking.
struct TalkOrb: View {
    let phase: WatsonModel.Phase
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            TimelineView(.animation(paused: phase == .idle)) { context in
                let t = context.date.timeIntervalSinceReferenceDate
                let wave: Double = phase == .listening ? 0.06 * sin(t * 4) : (phase == .speaking ? 0.04 * sin(t * 7) : 0)
                let scale = CGFloat(1 + wave)
                WatsonOrb(phase: activityPhase)
                    .rotationEffect(.degrees(phase == .thinking ? t.truncatingRemainder(dividingBy: 4) * 90 : 0))
                    .scaleEffect(scale)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private var activityPhase: WatsonPhase? {
        switch phase {
        case .idle: return nil
        case .listening: return .listening
        case .thinking: return .thinking
        case .speaking: return .done
        }
    }

    private var label: String {
        switch phase {
        case .idle: return "Talk to Watson"
        case .listening: return "Stop listening and send"
        case .thinking: return "Stop"
        case .speaking: return "Stop talking"
        }
    }
}

struct Bubble: View {
    let message: ChatMessage

    var body: some View {
        HStack {
            if message.role == .user { Spacer(minLength: 48) }
            Text(message.text)
                .font(.body)
                .textSelection(.enabled)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .foregroundStyle(message.role == .user ? Color.white : message.failed ? Color(red: 1, green: 0.55, blue: 0.55) : Color.primary)
                .background(
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .fill(message.role == .user ? AnyShapeStyle(Color.accentColor) : AnyShapeStyle(.ultraThinMaterial))
                )
                .contextMenu {
                    Button { UIPasteboard.general.string = message.text } label: { Label("Copy", systemImage: "doc.on.doc") }
                }
            if message.role == .watson { Spacer(minLength: 48) }
        }
        .transition(.asymmetric(insertion: .move(edge: .bottom).combined(with: .opacity), removal: .opacity))
    }
}

struct ThinkingBubble: View {
    let step: String?

    var body: some View {
        HStack(spacing: 8) {
            ProgressView().controlSize(.small)
            Text(step.map { "\($0)…" } ?? "Thinking…")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .contentTransition(.interpolate)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .animation(.snappy, value: step)
    }
}

struct EmptyState: View {
    let hasKey: Bool
    let openSettings: () -> Void

    var body: some View {
        VStack(spacing: 18) {
            WatsonOrb()
                .frame(width: 120, height: 120)
            Text("Tap the orb and talk")
                .font(.title2.weight(.semibold))
            Text("Ask about your day, add an event or a reminder, or look someone up.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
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

/// A deep night background with a faint glow in the orb's colours.
struct Backdrop: View {
    var body: some View {
        ZStack {
            Color(red: 0.04, green: 0.04, blue: 0.07)
            RadialGradient(colors: [Color(red: 0.35, green: 0.25, blue: 0.75).opacity(0.35), .clear], center: .bottom, startRadius: 10, endRadius: 480)
        }
        .ignoresSafeArea()
    }
}
