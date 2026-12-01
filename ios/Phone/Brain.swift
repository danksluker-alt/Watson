import Foundation

// Watson's brain on the iPhone: the Claude Messages API over HTTPS (there is no official Swift SDK), with
// the phone's own tools (Calendar, Reminders, Contacts). Kept cheap like the Mac app: Haiku, low effort,
// a short history of plain text, and a fixed system prompt + tool list so the prompt cache can hold.

enum BrainError: LocalizedError {
    case noKey
    case badKey
    case http(Int, String)
    case offline

    var errorDescription: String? {
        switch self {
        case .noKey: return "Add your Claude API key in Settings first."
        case .badKey: return "Your Claude API key was rejected. Check it in Settings."
        case .http(let code, let message): return "Claude couldn't answer (\(code)): \(message)"
        case .offline: return "I can't reach the internet right now."
        }
    }
}

final class Brain {
    static let model = "claude-haiku-5-5"
    private let endpoint = URL(string: "https://api.anthropic.com/v1/messages")!
    private let tools = DeviceTools()

    /// Byte-stable: no dates or names in here (the time goes on the user's message), so it caches.
    private let system = """
    You are Watson, a voice assistant on the user's iPhone. Answers are spoken aloud: keep them short, \
    warm and plain (one to three sentences), no Markdown, no lists unless asked. Use your tools for the \
    user's own Calendar, Reminders and Contacts; never guess what is in them. When the user asks you to \
    remember something ("remember I parked on level 3"), use remember; "forget …" uses forget; what you \
    remember is listed on their message. Times you send are local, \
    format YYYY-MM-DDTHH:mm. After adding something, say what you added in a few words. If a tool fails, \
    say so plainly; never claim something was done when it wasn't.
    """

    /// A tool that finished: what it was, and Watson's own words for the result.
    struct ToolDone: Sendable {
        var name: String
        var input: String
        var result: String
        var ok: Bool
    }

    /// One answer to the conversation so far. `onStep` reports what Watson is doing ("Checking your calendar"),
    /// `onDone` each tool that finished (for the Done for you widget), `memory` keeps or forgets a fact.
    func reply(history: [ChatMessage], memories: [String], apiKey: String?,
               onStep: @escaping @Sendable (String) -> Void,
               onDone: @escaping @Sendable (ToolDone) -> Void,
               memory: @escaping @Sendable (_ text: String, _ keep: Bool) async -> String) async throws -> String {
        guard let key = apiKey, !key.isEmpty else { throw BrainError.noKey }
        var messages = Self.messages(from: history, memories: memories)
        var spoken = ""
        // A request rarely needs more than a few tool rounds; the cap keeps a confused loop cheap.
        for _ in 0..<6 {
            let response = try await send(messages: messages, key: key)
            let content = response["content"] as? [[String: Any]] ?? []
            let stop = response["stop_reason"] as? String ?? "end_turn"
            let text = content.compactMap { $0["type"] as? String == "text" ? $0["text"] as? String : nil }.joined()
            if !text.isEmpty { spoken = text }
            switch stop {
            case "tool_use":
                // The assistant turn goes back exactly as it came (thinking blocks included), then every
                // tool's result in one user message.
                messages.append(["role": "assistant", "content": content])
                var results: [[String: Any]] = []
                for block in content where block["type"] as? String == "tool_use" {
                    let id = block["id"] as? String ?? ""
                    let name = block["name"] as? String ?? ""
                    let input = block["input"] as? [String: Any] ?? [:]
                    onStep(DeviceTools.stepTitle(name, input))
                    let main = (input["title"] as? String) ?? (input["text"] as? String) ?? (input["name"] as? String) ?? ""
                    do {
                        let out: String
                        if name == "remember" || name == "forget" {
                            let text = (input["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !text.isEmpty else { throw ToolError.bad("Say what to \(name).") }
                            out = await memory(text, name == "remember")
                        } else {
                            out = try await tools.run(name, input)
                        }
                        onDone(ToolDone(name: name, input: main, result: out, ok: true))
                        results.append(["type": "tool_result", "tool_use_id": id, "content": out])
                    } catch {
                        onDone(ToolDone(name: name, input: main, result: error.localizedDescription, ok: false))
                        results.append(["type": "tool_result", "tool_use_id": id, "content": error.localizedDescription, "is_error": true])
                    }
                }
                messages.append(["role": "user", "content": results])
            case "refusal":
                return "I can't help with that one."
            case "max_tokens":
                return spoken.isEmpty ? "That answer ran long. Ask me for a shorter one." : spoken + "…"
            default:
                return spoken.isEmpty ? "Done." : spoken
            }
        }
        return spoken.isEmpty ? "I got stuck on that one. Try asking another way." : spoken
    }

    /// The last few turns as plain text (cheap, and no old thinking blocks to carry), starting with the user,
    /// with the time and place on the newest message (not the system prompt, so the cache holds).
    static func messages(from history: [ChatMessage], memories: [String] = []) -> [[String: Any]] {
        var recent = Array(history.filter { !$0.failed }.suffix(12))
        while let first = recent.first, first.role != .user { recent.removeFirst() }
        var out: [[String: Any]] = recent.map { ["role": $0.role == .user ? "user" : "assistant", "content": $0.text] }
        if let last = out.indices.last, out[last]["role"] as? String == "user", let text = out[last]["content"] as? String {
            let f = DateFormatter()
            f.dateFormat = "EEEE, MMMM d, yyyy, h:mm a"
            var now = "(Now: \(f.string(from: Date())), time zone \(TimeZone.current.identifier).)"
            if !memories.isEmpty { now += "\n(You remember for the user: \(memories.prefix(20).joined(separator: "; ")).)" }
            out[last]["content"] = [["type": "text", "text": now], ["type": "text", "text": text]]
        }
        return out
    }

    private func send(messages: [[String: Any]], key: String) async throws -> [String: Any] {
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.timeoutInterval = 60
        request.setValue(key, forHTTPHeaderField: "x-api-key")
        request.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        let body: [String: Any] = [
            "model": Self.model,
            "max_tokens": 2048,
            // Short spoken answers: little thinking needed.
            "output_config": ["effort": "low"],
            // Caches the fixed prefix (tools + system) once it's long enough.
            "cache_control": ["type": "ephemeral"],
            "system": system,
            "tools": DeviceTools.definitions + DeviceTools.memoryTools,
            "messages": messages,
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw BrainError.offline
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        if status == 401 || status == 403 { throw BrainError.badKey }
        guard status == 200 else {
            let message = (json["error"] as? [String: Any])?["message"] as? String ?? "Unknown error"
            throw BrainError.http(status, message)
        }
        return json
    }
}
