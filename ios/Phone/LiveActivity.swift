import ActivityKit
import Foundation

// Watson's Live Activity: in the Dynamic Island and on the Lock Screen while it works on a request, then
// a short "Done" with the start of the answer. Started from the app (a free Apple ID can't push updates
// from a server, so it lives while Watson runs).

@MainActor
final class LiveActivity {
    private var activity: Activity<WatsonActivityAttributes>?
    private var startedAt = Date()
    private var request = ""

    var enabled: Bool { ActivityAuthorizationInfo().areActivitiesEnabled }

    func start(_ phase: WatsonPhase, title: String, request: String) {
        guard enabled else { return }
        self.request = request
        startedAt = Date()
        let state = WatsonActivityAttributes.ContentState(phase: phase, title: title, detail: request, startedAt: startedAt)
        if let activity {
            Task { await activity.update(ActivityContent(state: state, staleDate: nil)) }
            return
        }
        // Old ones (a crash, a quit) never pile up.
        for old in Activity<WatsonActivityAttributes>.activities {
            Task { await old.end(nil, dismissalPolicy: .immediate) }
        }
        activity = try? Activity.request(attributes: WatsonActivityAttributes(), content: ActivityContent(state: state, staleDate: Date().addingTimeInterval(120)), pushType: nil)
    }

    func update(_ phase: WatsonPhase, title: String) {
        guard let activity else { return }
        let state = WatsonActivityAttributes.ContentState(phase: phase, title: title, detail: request, startedAt: startedAt)
        Task { await activity.update(ActivityContent(state: state, staleDate: Date().addingTimeInterval(120))) }
    }

    /// The answer's first line stays a few seconds, then it goes.
    func finish(_ phase: WatsonPhase, answer: String) {
        guard let activity else { return }
        self.activity = nil
        let first = answer.split(whereSeparator: { $0 == "\n" }).first.map(String.init) ?? answer
        let state = WatsonActivityAttributes.ContentState(phase: phase, title: String(first.prefix(90)), detail: request, startedAt: startedAt)
        Task { await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(phase == .error ? 30 : 12))) }
    }

    func cancel() {
        guard let activity else { return }
        self.activity = nil
        Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }
}
