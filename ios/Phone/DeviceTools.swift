import Contacts
import EventKit
import Foundation

// The iPhone's own data, for Watson's brain: Calendar, Reminders and Contacts. The same rules as the Mac
// app: day names are understood (never a silent "today"), events are read back after adding, a list name
// finds the existing list ("grocery" → "Groceries"), and a date-only reminder is due at 9 in the morning.

enum ToolError: LocalizedError {
    case denied(String)
    case bad(String)
    var errorDescription: String? {
        switch self {
        case .denied(let what): return "Watson isn't allowed to use \(what). Turn it on in Settings → Privacy & Security → \(what) → Watson."
        case .bad(let why): return why
        }
    }
}

final class DeviceTools {
    private let store = EKEventStore()
    private let contacts = CNContactStore()

    /// A JSON-schema object (written out so Swift never has to guess a mixed literal's type).
    private static func object(_ properties: [String: [String: Any]], required: [String] = []) -> [String: Any] {
        var schema: [String: Any] = ["type": "object", "properties": properties]
        if !required.isEmpty { schema["required"] = required }
        return schema
    }
    private static let text: [String: Any] = ["type": "string"]
    private static let flag: [String: Any] = ["type": "boolean"]
    private static let texts: [String: Any] = ["type": "array", "items": ["type": "string"] as [String: Any]]

    private static func tool(_ name: String, _ description: String, _ schema: [String: Any]) -> [String: Any] {
        ["name": name, "description": description, "input_schema": schema]
    }

    static let definitions: [[String: Any]] = [
        tool("get_calendar",
             "Events from the user's calendars. range: today, tomorrow, week (next 7 days), next week, weekend, a weekday name (friday), YYYY-MM-DD, or YYYY-MM-DD..YYYY-MM-DD. query: words from an event's title to find it (looks 60 days ahead without a range).",
             object(["range": text, "query": text])),
        tool("add_calendar_event",
             "Add one event to the user's default calendar. Times local, YYYY-MM-DDTHH:mm. All-day: all_day true and start YYYY-MM-DD.",
             object(["title": text, "start": text, "end": text, "all_day": flag, "location": text], required: ["title", "start"])),
        tool("get_reminders",
             "Open reminders, from one list (list name) or all lists.",
             object(["list": text])),
        tool("add_reminder",
             "Add reminders. Several items (a shopping list) go in one call with titles. list: the list the user named (an existing list with a close name is used), else the default list. due: local YYYY-MM-DDTHH:mm or YYYY-MM-DD.",
             object(["titles": texts, "due": text, "list": text], required: ["titles"])),
        tool("find_contact",
             "Look up a person in the user's Contacts by name: phone numbers and email addresses.",
             object(["name": text], required: ["name"])),
    ]

    /// Kept by the app (they show on the Remembered widget), not by the iPhone's own apps.
    static let memoryTools: [[String: Any]] = [
        tool("remember", "Keep a short fact the user asked you to remember (\"I parked on level 3, spot B12\"), in their words, one fact per call.",
             object(["text": text], required: ["text"])),
        tool("forget", "Forget a fact you were asked to remember (words from it are enough).",
             object(["text": text], required: ["text"])),
    ]

    static func stepTitle(_ name: String, _ input: [String: Any]) -> String {
        switch name {
        case "get_calendar": return (input["query"] as? String).map { "Looking for “\($0)”" } ?? "Checking your calendar"
        case "add_calendar_event": return "Adding “\(input["title"] as? String ?? "the event")”"
        case "get_reminders": return "Checking your reminders"
        case "add_reminder": return "Adding to your reminders"
        case "find_contact": return "Looking up \(input["name"] as? String ?? "them")"
        case "remember": return "Remembering that"
        case "forget": return "Forgetting that"
        default: return "Working on it"
        }
    }

    func run(_ name: String, _ input: [String: Any]) async throws -> String {
        switch name {
        case "get_calendar": return try await calendar(range: input["range"] as? String, query: input["query"] as? String)
        case "add_calendar_event": return try await addEvent(input)
        case "get_reminders": return try await reminders(list: input["list"] as? String)
        case "add_reminder": return try await addReminders(input)
        case "find_contact": return try await findContact(input["name"] as? String ?? "")
        default: throw ToolError.bad("There's no tool called \(name).")
        }
    }

    // MARK: Calendar

    private func needEvents() async throws {
        let status = EKEventStore.authorizationStatus(for: .event)
        if status == .fullAccess { return }
        if status == .notDetermined, (try? await store.requestFullAccessToEvents()) == true { return }
        throw ToolError.denied("Calendars")
    }

    func calendar(range: String?, query: String?) async throws -> String {
        try await needEvents()
        let q = query?.trimmingCharacters(in: .whitespaces).lowercased() ?? ""
        let span = try DayRange.parse(range, search: !q.isEmpty)
        let end = Calendar.current.date(byAdding: .day, value: span.days, to: span.from)!
        let predicate = store.predicateForEvents(withStart: span.from, end: end, calendars: nil)
        var events = store.events(matching: predicate).sorted { $0.startDate < $1.startDate }
        if !q.isEmpty {
            let words = q.split(separator: " ").map(String.init)
            events = events.filter { e in
                let hay = "\(e.title ?? "") \(e.location ?? "")".lowercased()
                return words.allSatisfy { hay.contains($0) }
            }
        }
        let day = DateFormatter()
        day.dateFormat = "EEE MMM d"
        let time = DateFormatter()
        time.dateFormat = "h:mm a"
        let lines = events.prefix(40).map { e -> String in
            let when = e.isAllDay ? "\(day.string(from: e.startDate)), all day" : "\(day.string(from: e.startDate)) \(time.string(from: e.startDate))–\(time.string(from: e.endDate))"
            return "\(when): \(e.title ?? "Untitled")\(e.location.map { " @ \($0)" } ?? "")"
        }
        let title = q.isEmpty ? span.title : "“\(q)” · \(span.title)"
        return lines.isEmpty ? "\(title): nothing scheduled." : "\(title):\n" + lines.joined(separator: "\n")
    }

    func addEvent(_ input: [String: Any]) async throws -> String {
        try await needEvents()
        guard let title = (input["title"] as? String)?.trimmingCharacters(in: .whitespaces), !title.isEmpty else { throw ToolError.bad("The event needs a title.") }
        let allDay = input["all_day"] as? Bool ?? false
        guard let start = LocalTime.parse(input["start"] as? String) else { throw ToolError.bad("I couldn't read the start time.") }
        var end = LocalTime.parse(input["end"] as? String) ?? start.addingTimeInterval(allDay ? 86_400 : 3_600)
        // All-day: the end date counts ("Dec 4 to Dec 4" is that whole day).
        if allDay, input["end"] != nil { end = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: end))! }
        guard end > start else { throw ToolError.bad("The event ends before it starts.") }
        guard let target = store.defaultCalendarForNewEvents else { throw ToolError.bad("There's no calendar to add to.") }
        let event = EKEvent(eventStore: store)
        event.title = title
        event.startDate = start
        event.endDate = end
        event.isAllDay = allDay
        event.location = input["location"] as? String
        event.calendar = target
        try store.save(event, span: .thisEvent, commit: true)
        // Read back by its id before saying it's there.
        let saved = event.eventIdentifier.flatMap { store.event(withIdentifier: $0) } != nil
        let f = DateFormatter()
        f.dateFormat = allDay ? "EEEE, MMM d" : "EEEE, MMM d 'at' h:mm a"
        return saved ? "Added “\(title)” on \(f.string(from: start)) to \(target.title)." : "Saved “\(title)”, but it didn't show up when I checked. Say it may not have gone through."
    }

    // MARK: Reminders

    private func needReminders() async throws {
        let status = EKEventStore.authorizationStatus(for: .reminder)
        if status == .fullAccess { return }
        if status == .notDetermined, (try? await store.requestFullAccessToReminders()) == true { return }
        throw ToolError.denied("Reminders")
    }

    private func openReminders(in lists: [EKCalendar]?) async -> [EKReminder] {
        let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: lists)
        return await withCheckedContinuation { cont in
            store.fetchReminders(matching: predicate) { cont.resume(returning: $0 ?? []) }
        }
    }

    /// The existing list a spoken name means: exact first, then the same key ("grocery" → "Groceries").
    private func list(named name: String) -> EKCalendar? {
        let lists = store.calendars(for: .reminder)
        if let exact = lists.first(where: { $0.title.caseInsensitiveCompare(name) == .orderedSame }) { return exact }
        let key = ListKey.of(name)
        let close = lists.filter { ListKey.of($0.title) == key }
        return close.count == 1 ? close[0] : nil
    }

    func reminders(list name: String?) async throws -> String {
        try await needReminders()
        var lists: [EKCalendar]? = nil
        if let name, !name.isEmpty {
            guard let found = list(named: name) else { return "There's no list called “\(name)”." }
            lists = [found]
        }
        let items = await openReminders(in: lists)
        if items.isEmpty { return "No open reminders\(name.map { " in \($0)" } ?? "")." }
        return items.prefix(30).map { "\($0.title ?? "") (\($0.calendar.title))" }.joined(separator: "\n")
    }

    func addReminders(_ input: [String: Any]) async throws -> String {
        try await needReminders()
        let titles = ((input["titles"] as? [String]) ?? []).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        guard !titles.isEmpty else { throw ToolError.bad("Say what to remind you of.") }
        var target = store.defaultCalendarForNewReminders()
        var made = false
        if let name = (input["list"] as? String)?.trimmingCharacters(in: .whitespaces), !name.isEmpty {
            if let found = list(named: name) {
                target = found
            } else if let source = (store.defaultCalendarForNewReminders() ?? store.calendars(for: .reminder).first)?.source {
                let list = EKCalendar(for: .reminder, eventStore: store)
                list.title = name.prefix(1).uppercased() + name.dropFirst()
                list.source = source
                try store.saveCalendar(list, commit: true)
                target = list
                made = true
            }
        }
        guard let calendar = target else { throw ToolError.bad("There's no Reminders list to add to.") }
        // A date with no time is due that morning at 9, not at midnight.
        var due: Date? = nil
        if let raw = input["due"] as? String { due = LocalTime.parse(raw.count == 10 ? raw + "T09:00" : raw) }
        var added: [String] = []
        var failed: [String] = []
        for title in titles {
            let r = EKReminder(eventStore: store)
            r.title = title
            r.calendar = calendar
            if let due {
                r.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: due)
                r.addAlarm(EKAlarm(absoluteDate: due))
            }
            do {
                try store.save(r, commit: false)
                added.append(title)
            } catch {
                failed.append(title)
            }
        }
        try store.commit()
        let what = added.count == 1 ? "“\(added[0])”" : "\(added.count) reminders"
        let missed = failed.isEmpty ? "" : " Couldn't add \(failed.joined(separator: ", ")); never add the others again."
        return "Added \(what) to \(made ? "a new list called " : "")\(calendar.title).\(missed)"
    }

    // MARK: Contacts

    func findContact(_ name: String) async throws -> String {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        if status == .notDetermined { _ = try? await contacts.requestAccess(for: .contacts) }
        guard CNContactStore.authorizationStatus(for: .contacts) == .authorized else { throw ToolError.denied("Contacts") }
        let keys: [CNKeyDescriptor] = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactNicknameKey, CNContactPhoneNumbersKey, CNContactEmailAddressesKey] as [CNKeyDescriptor]
        let found = try contacts.unifiedContacts(matching: CNContact.predicateForContacts(matchingName: name), keysToFetch: keys)
        if found.isEmpty { return "No one called “\(name)” in Contacts." }
        return found.prefix(5).map { c in
            let phones = c.phoneNumbers.map { $0.value.stringValue }.joined(separator: ", ")
            let emails = c.emailAddresses.map { $0.value as String }.joined(separator: ", ")
            return "\(c.givenName) \(c.familyName)".trimmingCharacters(in: .whitespaces) + (phones.isEmpty ? "" : " · \(phones)") + (emails.isEmpty ? "" : " · \(emails)")
        }.joined(separator: "\n")
    }
}

/// "2026-12-04T15:00" or "2026-12-04", local time.
enum LocalTime {
    static func parse(_ s: String?) -> Date? {
        guard let s = s?.trimmingCharacters(in: .whitespaces), !s.isEmpty else { return nil }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        for format in ["yyyy-MM-dd'T'HH:mm", "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd"] {
            f.dateFormat = format
            if let d = f.date(from: s) { return d }
        }
        return nil
    }
}

/// A list name reduced to what matters: lower case, letters and digits, singular (as on the Mac).
enum ListKey {
    static func of(_ name: String) -> String {
        let k = name.lowercased().filter { $0.isLetter || $0.isNumber }
        if k.hasSuffix("ies"), k.count > 4 { return String(k.dropLast(3)) + "y" }
        for end in ["ses", "xes", "ches", "shes"] where k.hasSuffix(end) { return String(k.dropLast(2)) }
        if k.hasSuffix("s"), !k.hasSuffix("ss"), k.count > 3 { return String(k.dropLast()) }
        return k
    }
}

/// Which days a calendar request means (the same words as the Mac app). Unknown words are an error.
struct DayRange {
    let from: Date
    let days: Int
    let title: String

    static func parse(_ raw: String?, search: Bool, now: Date = Date()) throws -> DayRange {
        let cal = Calendar.current
        let today = cal.startOfDay(for: now)
        let r = (raw ?? "").trimmingCharacters(in: .whitespaces).lowercased()
        func add(_ n: Int) -> Date { cal.date(byAdding: .day, value: n, to: today)! }
        let long = DateFormatter()
        long.dateFormat = "EEEE, MMM d"
        func one(_ d: Date) -> DayRange {
            let n = cal.dateComponents([.day], from: today, to: d).day ?? 0
            return DayRange(from: d, days: 1, title: n == 0 ? "Today" : n == 1 ? "Tomorrow" : long.string(from: d))
        }
        if r.isEmpty { return search ? DayRange(from: today, days: 60, title: "Next 60 days") : one(today) }
        switch r {
        case "today": return one(today)
        case "tomorrow": return one(add(1))
        case "yesterday": return one(add(-1))
        case "week", "this week", "next 7 days": return DayRange(from: today, days: 7, title: "Next 7 days")
        case "next week":
            let weekday = cal.component(.weekday, from: today) // 1 = Sunday
            let monday = add(((9 - weekday) % 7 == 0) ? 7 : (9 - weekday) % 7)
            return DayRange(from: monday, days: 7, title: "Next week")
        case "weekend", "this weekend":
            let weekday = cal.component(.weekday, from: today)
            if weekday == 1 { return DayRange(from: today, days: 1, title: "This weekend") }
            return DayRange(from: add(7 - weekday), days: 2, title: "This weekend")
        default: break
        }
        let names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
        let bare = r.replacingOccurrences(of: "this ", with: "").replacingOccurrences(of: "next ", with: "").replacingOccurrences(of: "on ", with: "")
        if let i = names.firstIndex(of: bare) {
            let weekday = cal.component(.weekday, from: today) - 1
            return one(add((i - weekday + 7) % 7))
        }
        if let d = LocalTime.parse(r), r.count == 10 { return one(cal.startOfDay(for: d)) }
        let parts = r.components(separatedBy: "..").map { $0.trimmingCharacters(in: .whitespaces) }
        if parts.count == 2, let a = LocalTime.parse(parts[0]), let b = LocalTime.parse(parts[1]), b >= a {
            let days = min(92, (cal.dateComponents([.day], from: cal.startOfDay(for: a), to: cal.startOfDay(for: b)).day ?? 0) + 1)
            let short = DateFormatter()
            short.dateFormat = "MMM d"
            return DayRange(from: cal.startOfDay(for: a), days: days, title: "\(short.string(from: a)) – \(short.string(from: b))")
        }
        throw ToolError.bad("I can't read the date range “\(raw ?? "")”. Use today, tomorrow, week, next week, weekend, a weekday name, YYYY-MM-DD, or YYYY-MM-DD..YYYY-MM-DD.")
    }
}
