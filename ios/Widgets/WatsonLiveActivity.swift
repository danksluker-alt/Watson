import ActivityKit
import SwiftUI
import WidgetKit

// Watson in the Dynamic Island and on the Lock Screen while it works: the orb in the phase's colour,
// one word by the camera, and when expanded what it's doing, your request and a running timer.
// Layout adapted from Coucou's Live Activity (MIT, THIRD_PARTY_NOTICES.md), with Watson's own orb.

struct WatsonLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WatsonActivityAttributes.self) { context in
            LockScreenActivity(state: context.state, stale: context.isStale)
                .activityBackgroundTint(Color.black.opacity(0.35))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "watson://open"))
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    OrbSwap(phase: state.phase)
                        .frame(width: 44, height: 44)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(state.title)
                            .font(.headline)
                            .lineLimit(2)
                            .contentTransition(.interpolate)
                        if !state.detail.isEmpty {
                            Text("“\(state.detail)”")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .animation(.phaseChange, value: state)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    if state.phase.isActive {
                        Text(state.startedAt, style: .timer)
                            .font(.caption.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .frame(width: 44, alignment: .trailing)
                            .padding(.trailing, 4)
                    } else {
                        Image(systemName: state.phase == .done ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                            .foregroundStyle(state.phase.color)
                            .padding(.trailing, 4)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    PhaseBar(phase: state.phase)
                        .padding(.horizontal, 6)
                        .padding(.top, 4)
                }
            } compactLeading: {
                OrbSwap(phase: state.phase)
                    .frame(width: 22, height: 22)
            } compactTrailing: {
                Text(state.phase.word)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(state.phase.color)
                    .contentTransition(.interpolate)
                    .animation(.phaseChange, value: state.phase)
            } minimal: {
                OrbSwap(phase: state.phase)
                    .frame(width: 20, height: 20)
            }
            .keylineTint(state.phase.color)
            .widgetURL(URL(string: "watson://open"))
        }
    }
}

struct LockScreenActivity: View {
    let state: WatsonActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        HStack(spacing: 14) {
            OrbSwap(phase: state.phase)
                .frame(width: 48, height: 48)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(stale ? "Watson went quiet" : state.title)
                        .font(.headline)
                        .lineLimit(2)
                        .contentTransition(.interpolate)
                    Spacer(minLength: 0)
                    if state.phase.isActive && !stale {
                        Text(state.startedAt, style: .timer)
                            .font(.subheadline.monospacedDigit())
                            .foregroundStyle(.secondary)
                            .frame(width: 48, alignment: .trailing)
                    }
                }
                if !state.detail.isEmpty {
                    Text("“\(state.detail)”")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                PhaseBar(phase: state.phase).padding(.top, 2)
            }
        }
        .foregroundStyle(.white)
        .padding(16)
        .animation(.phaseChange, value: state)
    }
}

/// The orb with a little pop when the phase changes: the old one fades, the new one grows in.
struct OrbSwap: View {
    let phase: WatsonPhase

    var body: some View {
        ZStack {
            WatsonOrb(phase: phase)
                .id(phase)
                .transition(.orbSwap)
        }
        .animation(.phaseChange, value: phase)
    }
}

/// Four steps: heard → thinking → working → done, filled up to now, in the phase's colour.
struct PhaseBar: View {
    let phase: WatsonPhase

    private var index: Int {
        switch phase {
        case .listening: return 0
        case .thinking: return 1
        case .working, .waiting: return 2
        case .done, .error: return 3
        }
    }

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<4, id: \.self) { step in
                Capsule()
                    .fill(step <= index ? phase.color : Color.white.opacity(0.18))
                    .frame(height: 4)
            }
        }
        .animation(.phaseChange, value: index)
    }
}
