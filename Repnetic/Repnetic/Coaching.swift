import Foundation
import Observation

// A PT's client, or an invite still waiting. `id` is the link between the two, never the client's own
struct Client: Decodable, Equatable, Identifiable {
    var id: Int
    var name: String? // nil for an invite, so the list never says who has an account
    var email, status: String
    var since: Date

    var isActive: Bool { status == "active" }
}

// GET /me/coach: a member's PT, the ones they had and left messages with
struct MyCoach: Decodable, Equatable {
    struct Last: Decodable, Equatable { var mine: Bool, text: String, sentAt: Date }
    struct Pt: Decodable, Equatable, Identifiable {
        var id: Int
        var name: String
        var since, endedAt: Date?
        var last: Last?
    }

    var active: Pt?
    var past: [Pt]
}

func firstName(_ name: String) -> String { String(name.prefix { $0 != " " }) }

struct ChatMessage: Decodable, Equatable, Identifiable {
    var id: Int
    var mine: Bool
    var text: String // "": deleted
    var sentAt: Date
    var edited: Bool
    var readAt: Date?
    var sendId: String?
}

// Messages, oldest first. The rules are the website's (messages.js)
struct ChatPage: Decodable, Equatable {
    var messages: [ChatMessage]
    var more: Bool // there are older ones
    var ended: Bool

    // A fresh last page put onto the ones here. Older pages already opened stay, and so does one just sent that the
    // fresh page, asked for a moment before, doesn't have yet
    func adding(_ page: ChatPage) -> ChatPage {
        guard let first = page.messages.first?.id, let last = messages.last?.id else { return messages.isEmpty ? page : self }
        // More than a page came in since (the phone was away): the ones between aren't here, so start again
        if page.more, first > last { return page }
        let older = messages.filter { $0.id < first }, newer = messages.filter { $0.id > page.messages.last!.id }
        return ChatPage(messages: older + page.messages + newer, more: older.isEmpty ? page.more : more, ended: page.ended)
    }

    // One put in, or changed, in its place
    func putting(_ message: ChatMessage) -> ChatPage {
        var page = self
        page.messages = (messages.filter { $0.id != message.id } + [message]).sorted { $0.id < $1.id }
        return page
    }
}

// "Today", "Yesterday", "Monday 21 December"
func dayLine(_ date: Date, now: Date = .now) -> String {
    switch Day.of(date) {
    case Day.of(now): String(localized: "Today")
    case Day.add(-1, to: Day.of(now)): String(localized: "Yesterday")
    default: date.formatted(.dateTime.weekday(.wide).day().month(.wide))
    }
}

func timeText(_ date: Date) -> String { date.formatted(date: .omitted, time: .shortened) }

// One chat: what's been said, what's half typed and what didn't send. Kept until log out, so closing it loses nothing
@Observable
final class Chat {
    struct Unsent: Identifiable {
        var id, text: String
        var error: String? // none while it's on its way
    }

    private(set) var page: ChatPage?
    private(set) var gone = false // the coaching ended, and this is the PT
    private(set) var error = ""
    private(set) var unsent: [Unsent] = []
    var text = ""
    @ObservationIgnored private let id: Int
    @ObservationIgnored private let session: Session
    @ObservationIgnored private var queue: Task<Void, Never>?

    init(_ id: Int, _ session: Session) { (self.id, self.session) = (id, session) }

    var messages: [ChatMessage] { page?.messages ?? [] }
    // One whose answer was lost may have arrived: then it's in the chat, and isn't shown twice
    var waiting: [Unsent] { unsent.filter { u in !messages.contains { $0.sendId == u.id } } }

    // `read`: their messages have been on screen
    func look(read: () -> Void) async {
        do {
            let now: ChatPage = try await session.get("/chats/\(id)/messages")
            guard !Task.isCancelled else { return }
            (page, error) = (page?.adding(now) ?? now, "")
            guard let last = now.messages.last(where: { !$0.mine && $0.readAt == nil }) else { return }
            // If this fails, the next look finds them unread again and says so again
            if (try? await session.send("PUT", "/chats/\(id)/read", ["upTo": last.id])) != nil { read() }
        } catch {
            guard !Task.isCancelled else { return }
            if (error as? ApiError)?.status == 404 { gone = true } else { self.error = error.localizedDescription }
        }
    }

    func loadOlder() async throws {
        guard let first = messages.first?.id else { return }
        let older: ChatPage = try await session.get("/chats/\(id)/messages?before=\(first)")
        page?.messages.insert(contentsOf: older.messages, at: 0)
        page?.more = older.more
    }

    func send(_ text: String) {
        let new = Unsent(id: newId(), text: text)
        unsent.append(new)
        deliver(new.id)
    }

    // One after the other, or two sent quickly could arrive the wrong way round
    func deliver(_ sendId: String) {
        guard let i = unsent.firstIndex(where: { $0.id == sendId }) else { return }
        unsent[i].error = nil
        let (text, before) = (unsent[i].text, queue)
        queue = Task {
            await before?.value
            do {
                let sent: ChatMessage = try Api.read(await session.send("POST", "/chats/\(id)/messages", ["text": text, "sendId": sendId]))
                page = (page ?? ChatPage(messages: [], more: false, ended: false)).putting(sent)
                unsent.removeAll { $0.id == sendId }
            } catch {
                // No status: no signal. Else the API says what's wrong
                let why = isAnswer(error) ? error.localizedDescription : String(localized: "Not sent.")
                if let i = unsent.firstIndex(where: { $0.id == sendId }) { unsent[i].error = why }
            }
        }
    }

    func drop(_ sendId: String) { unsent.removeAll { $0.id == sendId } }

    func edit(_ message: Int, _ text: String) async throws {
        page = page?.putting(try Api.read(await session.send("PUT", "/chats/\(id)/messages/\(message)", ["text": text])))
    }

    func delete(_ message: Int) async throws {
        page = page?.putting(try Api.read(await session.send("DELETE", "/chats/\(id)/messages/\(message)", [String: String]())))
    }

    func report(_ why: String) async throws { try await session.send("POST", "/chats/\(id)/report", ["why": why]) }
}

// A PT's clients, a member's PT, and the messages between them
@Observable
final class Coaching {
    private struct Unread: Decodable { var id: Int, coach: Bool, count: Int } // coach: this member is the PT
    private struct News: Decodable { var seen: Int }

    private(set) var clients: [Client]?
    private(set) var mine: MyCoach?
    private(set) var news = 0 // goes up as something happens in a chat: what's on screen looks again
    private var unread: [Unread] = []
    @ObservationIgnored private var chats: [Int: Chat] = [:]
    @ObservationIgnored private var files: [Int: ClientFile] = [:]
    @ObservationIgnored private let session: Session

    init(_ session: Session) { self.session = session }

    func unread(in id: Int) -> Int { unread.first { $0.id == id }?.count ?? 0 }
    func unread(asPt: Bool) -> Int { unread.filter { $0.coach == asPt }.reduce(0) { $0 + $1.count } }
    func hasRead(_ id: Int) { unread.removeAll { $0.id == id } }

    func chat(_ id: Int) -> Chat {
        if let had = chats[id] { return had }
        let chat = Chat(id, session)
        chats[id] = chat
        return chat
    }

    func file(_ id: Int) -> ClientFile {
        if let had = files[id] { return had }
        let file = ClientFile(id, session)
        files[id] = file
        return file
    }

    // While the app is on screen, one question stays open with the API, which answers as something happens in a chat.
    // It only knows of news from its own process, so this looks after a quiet or failed one too
    func listen() async {
        var seen = 0
        while !Task.isCancelled {
            let answer: News? = try? await session.get("/chats/wait?seen=\(seen)", timeout: 40)
            guard !Task.isCancelled else { return }
            if let answer { seen = answer.seen }
            news += 1
            if let now: [Unread] = try? await session.get("/chats/unread"), !Task.isCancelled { unread = now }
            // A second at least, so a burst of messages is a few looks, not one each
            try? await Task.sleep(for: .seconds(answer == nil ? 10 : 1))
        }
    }

    // MARK: A PT's

    func loadClients() async throws { clients = try await session.get("/coach/clients") }

    func invite(_ email: String) async throws {
        try await session.send("POST", "/coach/clients", ["email": email])
        try? await loadClients() // sent, so a list that won't load is no failure
    }

    // Or cancels an invite
    func end(_ client: Client) async throws {
        try await session.send("POST", "/coach/clients/\(client.id)/end", [String: String]())
        clients?.removeAll { $0.id == client.id }
        try? await loadClients()
    }

    // MARK: A member's

    func loadMine() async throws {
        mine = try await session.get("/me/coach")
        keepAccount()
    }

    func endMine(_ pt: MyCoach.Pt) async throws {
        try await session.send("POST", "/me/coach/\(pt.id)/end", [String: String]())
        mine?.active = nil
        if pt.last != nil { mine?.past.insert(with(pt) { $0.endedAt = .now }, at: 0) }
        keepAccount()
    }

    func deleteChat(_ pt: MyCoach.Pt) async throws {
        try await session.delete("/chats/\(pt.id)")
        mine?.past.removeAll { $0.id == pt.id }
        chats[pt.id] = nil
        keepAccount()
    }

    private func keepAccount() { session.coached(hasPt: mine?.active != nil, pastPt: mine?.past.isEmpty == false) }
}

// What a PT sees of one client, and changes. Kept until log out, so a page opened again shows at once
@Observable
final class ClientFile {
    private(set) var gone = false // they ended coaching, or closed their account
    private(set) var workouts: [PastWorkout]? // newest first, a page of 200 at a time
    private(set) var hasMore = false
    private(set) var foods: [String: [FoodEntry]] = [:]
    private(set) var weights: [WeighIn]?
    private(set) var routines: [Routine]?
    private(set) var targets: Profile?? // .some(nil): they've set none
    @ObservationIgnored private let session: Session
    @ObservationIgnored private let path: String

    init(_ id: Int, _ session: Session) { (self.session, path) = (session, "/coach/clients/\(id)") }

    // Every call goes through these: once it's over, each of them answers the same 410
    private func noted(_ error: Error) -> Error {
        if (error as? ApiError)?.status == 410 { gone = true }
        return error
    }
    private func get<T: Decodable>(_ part: String) async throws -> T { do { return try await session.get(path + part) } catch { throw noted(error) } }
    private func send(_ method: String, _ part: String, _ body: some Encodable) async throws { do { try await session.send(method, path + part, body) } catch { throw noted(error) } }

    func loadWorkouts() async throws {
        let page: [PastWorkout] = try await get("/workouts")
        (workouts, hasMore) = (page, page.count == 200)
    }

    func loadOlder() async throws {
        let page: [PastWorkout] = try await get("/workouts?offset=\(workouts?.count ?? 0)")
        // One saved meanwhile shifts the pages, which would repeat one
        workouts = (workouts ?? []) + page.filter { new in !(workouts ?? []).contains { $0.id == new.id } }
        hasMore = page.count == 200
    }

    func workout(_ id: Int) async throws -> WorkoutDetail { try await get("/workouts/\(id)") }
    func loadFood(_ day: String) async throws { foods[day] = try await get("/food?date=\(day)") }
    func loadWeights() async throws { weights = try await get("/weights") }
    func loadRoutines() async throws { routines = try await get("/routines") }

    func loadTargets() async throws {
        let now: Profile? = try await get("/targets")
        targets = .some(now)
    }

    func save(_ routine: NewRoutine, id: Int?) async throws {
        try await send(id == nil ? "POST" : "PUT", id.map { "/routines/\($0)" } ?? "/routines", routine)
        try? await loadRoutines() // saved, so a list that won't load is no failure
    }

    func deleteRoutine(_ id: Int) async throws {
        try await send("DELETE", "/routines/\(id)", [String: String]())
        routines?.removeAll { $0.id == id }
    }

    func save(_ targets: Profile) async throws {
        try await send("PUT", "/targets", targets)
        self.targets = .some(targets)
    }
}
