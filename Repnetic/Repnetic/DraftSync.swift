import Foundation

// The workout in progress on the member's other devices, the website's too (gym-web/src/draftSync.js). This
// phone's own copy is what the app runs on, so all of this can fail and nothing stops working. Each change goes
// to the server a moment later; coming back to the app fetches what another device did meanwhile

// MARK: As the website keeps one (Draft.jsx), so either can go on with the other's. Times are in ms

private extension Date {
    init(ms: Double) { self.init(timeIntervalSince1970: ms / 1000) }
    var ms: Int { Int((timeIntervalSince1970 * 1000).rounded()) }
}

extension WorkSet: Codable {
    private enum Keys: CodingKey { case weight, kg, reps, rir, done, doneAt, pr, side, type }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        self.init(
            weight: try c.decodeIfPresent(String.self, forKey: .weight) ?? "", kg: try c.decodeIfPresent(Double.self, forKey: .kg),
            reps: try c.decodeIfPresent(String.self, forKey: .reps) ?? "", rir: try c.decodeIfPresent(String.self, forKey: .rir) ?? "",
            done: try c.decodeIfPresent(Bool.self, forKey: .done) ?? false,
            doneAt: try c.decodeIfPresent(Double.self, forKey: .doneAt).map { Date(ms: $0) },
            pr: try c.decodeIfPresent(Bool.self, forKey: .pr) ?? false, side: try c.decodeIfPresent(String.self, forKey: .side),
            type: try c.decodeIfPresent(SetType.self, forKey: .type))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(weight, forKey: .weight)
        try c.encodeIfPresent(kg, forKey: .kg)
        try c.encode(reps, forKey: .reps)
        try c.encode(rir, forKey: .rir)
        try c.encode(done, forKey: .done)
        try c.encodeIfPresent(doneAt?.ms, forKey: .doneAt)
        if pr { try c.encode(pr, forKey: .pr) }
        try c.encodeIfPresent(side, forKey: .side)
        try c.encodeIfPresent(type, forKey: .type)
    }
}

extension WorkExercise: Codable {
    private enum Keys: CodingKey {
        case added, id, name, equipment, targetReps, targetKg, targetRir, unilateral, withNext, notes, best, bestReps, next, previous, plates, from, sets
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        self.init(
            id: try c.decodeIfPresent(String.self, forKey: .added).flatMap(UUID.init) ?? UUID(),
            exerciseId: try c.decode(Int.self, forKey: .id), name: try c.decode(String.self, forKey: .name),
            equipment: try c.decodeIfPresent(String.self, forKey: .equipment),
            targetReps: try c.decodeIfPresent(Int.self, forKey: .targetReps), targetKg: try c.decodeIfPresent(Double.self, forKey: .targetKg),
            targetRir: try c.decodeIfPresent(Int.self, forKey: .targetRir),
            unilateral: try c.decodeIfPresent(Bool.self, forKey: .unilateral) ?? false,
            withNext: try c.decodeIfPresent(Bool.self, forKey: .withNext) ?? false,
            notes: try c.decodeIfPresent(String.self, forKey: .notes) ?? "",
            bests: Bests(
                e1rmKg: try c.decodeIfPresent(Double.self, forKey: .best), bodyweightReps: try c.decodeIfPresent(Int.self, forKey: .bestReps),
                next: try c.decodeIfPresent(NextLift.self, forKey: .next), previous: try c.decodeIfPresent([LastSet].self, forKey: .previous) ?? []),
            plates: try c.decodeIfPresent([Double].self, forKey: .plates), from: try c.decodeIfPresent(Int.self, forKey: .from),
            sets: try c.decode([WorkSet].self, forKey: .sets))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(id.uuidString.lowercased(), forKey: .added) // as the website writes one, which compares them as text
        try c.encode(exerciseId, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encodeIfPresent(equipment, forKey: .equipment)
        try c.encodeIfPresent(targetReps, forKey: .targetReps)
        try c.encodeIfPresent(targetKg, forKey: .targetKg)
        try c.encodeIfPresent(targetRir, forKey: .targetRir)
        try c.encode(unilateral, forKey: .unilateral)
        try c.encode(withNext, forKey: .withNext)
        try c.encode(notes, forKey: .notes)
        try c.encodeIfPresent(bests.e1rmKg, forKey: .best)
        try c.encodeIfPresent(bests.bodyweightReps, forKey: .bestReps)
        try c.encodeIfPresent(bests.next, forKey: .next)
        try c.encode(bests.previous, forKey: .previous)
        try c.encodeIfPresent(plates, forKey: .plates)
        try c.encodeIfPresent(from, forKey: .from)
        try c.encode(sets, forKey: .sets)
    }
}

extension Rest: Codable {
    private enum Keys: CodingKey { case from, ends }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        self.init(from: Date(ms: try c.decode(Double.self, forKey: .from)), ends: Date(ms: try c.decode(Double.self, forKey: .ends)))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(from.ms, forKey: .from)
        try c.encode(ends.ms, forKey: .ends)
    }
}

extension Draft: Codable {
    private enum Keys: CodingKey { case clientId, name, startedAt, unit, notes, bodyKg, rest, past, minutes, exercises }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        self.init(
            clientId: try c.decode(String.self, forKey: .clientId), name: try c.decode(String.self, forKey: .name),
            startedAt: Date(ms: try c.decode(Double.self, forKey: .startedAt)), unit: try c.decodeIfPresent(WeightUnit.self, forKey: .unit) ?? .kg,
            notes: try c.decodeIfPresent(String.self, forKey: .notes) ?? "", bodyKg: try c.decodeIfPresent(Double.self, forKey: .bodyKg),
            rest: try c.decodeIfPresent(Rest.self, forKey: .rest), past: try c.decodeIfPresent(Bool.self, forKey: .past) ?? false,
            minutes: try c.decodeIfPresent(String.self, forKey: .minutes) ?? "", exercises: try c.decode([WorkExercise].self, forKey: .exercises))
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(clientId, forKey: .clientId)
        try c.encode(name, forKey: .name)
        try c.encode(startedAt.ms, forKey: .startedAt)
        try c.encode(unit, forKey: .unit)
        try c.encode(notes, forKey: .notes)
        try c.encodeIfPresent(bodyKg, forKey: .bodyKg)
        try c.encodeIfPresent(rest, forKey: .rest)
        if past {
            try c.encode(past, forKey: .past)
            try c.encode(minutes, forKey: .minutes)
        }
        try c.encode(exercises, forKey: .exercises)
    }

    // As the server keeps it. nil: one it can't be read from
    var text: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys // so the same workout is the same text
        return (try? encoder.encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? ""
    }

    init?(text: String) {
        guard let draft = try? JSONDecoder().decode(Draft.self, from: Data(text.utf8)) else { return nil }
        self = draft
    }
}

// MARK: Which one goes on

// A tick is known by its time, so it's still the same one after a set above it is removed
private func times(_ draft: Draft?) -> Set<Int> { Set(draft?.sets.filter(\.done).compactMap(\.doneAt?.ms) ?? []) }

extension Draft {
    // The sets ticked since `base`
    func ticks(since base: Draft?) -> [WorkSet] {
        let old = times(base)
        return sets.filter { set in set.done && !(set.doneAt.map { old.contains($0.ms) } ?? false) }
    }

    // Both devices changed the same workout: this one's copy, plus the sets ticked on the other since `base`
    // (nil: not known). A set ticked on both was the same set, so this one's stays
    func merged(with theirs: Draft, base: Draft?) -> Draft {
        let known = times(base).union(times(self))
        func fresh(_ s: WorkSet) -> Bool { s.done && !(s.doneAt.map { known.contains($0.ms) } ?? false) }
        var mine = self
        for e in theirs.exercises where e.sets.contains(where: fresh) {
            guard let at = mine.exercises.firstIndex(where: { $0.id == e.id }) else {
                mine.exercises.append(e)
                continue
            }
            let had = mine.exercises[at].sets
            for (j, s) in e.sets.enumerated() where fresh(s) {
                if !had.indices.contains(j) { mine.exercises[at].sets.append(s) } else if !had[j].done { mine.exercises[at].sets[j] = s }
            }
        }
        return mine
    }

    // What to do with the server's answer. `base`: this phone's workout as last agreed, nil if the server never
    // had it. `ended`: this phone's own was finished or discarded on another device
    enum Answer: String { case nothing, take, same, late, end, send, replace, two }

    static func decide(mine: Draft?, base: Draft?, theirs: Draft?, ended: Bool) -> Answer {
        guard let mine else { return theirs == nil ? .nothing : .take }
        if theirs?.clientId == mine.clientId { return .same }
        // Another one in its place on the server means it ended there too
        if ended || base != nil && theirs != nil { return mine.ticks(since: base).isEmpty ? .end : .late }
        guard let theirs else { return .send }
        if !mine.sets.contains(where: \.done) { return .take }
        return theirs.sets.contains(where: \.done) ? .two : .replace
    }
}

// MARK: Keeping them in step

@Observable
final class DraftSync {
    // GET /me/draft
    struct Found: Decodable {
        struct Kept: Decodable, Equatable { var clientId: String, version: Int, body: String }
        var finished, discarded: Bool
        var draft: Kept?
    }

    // What the server and this phone last agreed on. `elsewhere`: it was started on another device
    private struct Agreed: Codable { var id: String, version: Int, body: String, elsewhere: Bool }

    // A question only the member can answer
    enum Ask {
        case two(mine: Draft, theirs: Draft, found: Found.Kept)
        case late(name: String, finished: Bool, sets: Int)
    }

    private(set) var isChecked = false // the server has answered, or can't: no workout here means none anywhere
    private(set) var ask: Ask?
    var note = "" // for a screen with no workout on it
    var toast = "" // for the workout

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let userId: String
    @ObservationIgnored private weak var workouts: Workouts?
    @ObservationIgnored private var busy = false
    @ObservationIgnored private var again = false // asked for while one was running
    @ObservationIgnored private var fetchNext = false // the next run fetches first, instead of only sending
    @ObservationIgnored private var unanswered = false // a question was closed: nothing is sent until they come back
    @ObservationIgnored private var timer: Task<Void, Never>?

    init(_ session: Session, _ workouts: Workouts) {
        (self.session, self.workouts, userId) = (session, workouts, session.userId)
    }

    private var agreedFile: String { "agreed-\(userId)" }
    private var goneFile: String { "gone-\(userId)" } // workouts discarded here that the server may not know about yet
    private var gone: [String] { Kept.read([String].self, goneFile) ?? [] }

    private func agreed(_ id: String?) -> Agreed? {
        let kept = Kept.read(Agreed.self, agreedFile)
        return kept?.id == id ? kept : nil
    }

    var isFromElsewhere: Bool { agreed(workouts?.draft?.clientId)?.elsewhere == true }

    // On coming back to the app, and after an upload
    func fetch() {
        (fetchNext, unanswered, ask) = (true, false, nil)
        run()
    }

    // Sent once the member pauses
    func changed() {
        note = ""
        timer?.cancel()
        timer = Task {
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { run() }
        }
    }

    // The phone put down: a change still waiting goes now
    func sendNow() {
        timer?.cancel()
        run()
    }

    // Thrown away here, so it mustn't come back from the server
    func discarded(_ id: String) {
        ended()
        forget(id)
    }

    // The account's copy of a workout that's over on this phone
    func forget(_ id: String) {
        Kept.write(gone + [id], goneFile)
        fetch()
    }

    func ended() { Kept.remove(agreedFile) }

    // One at a time: a save and a fetch at once would each work from what the other is changing
    private func run() {
        guard !busy else { return again = true }
        busy = true
        Task {
            do {
                repeat {
                    again = false
                    let fetching = fetchNext
                    fetchNext = false
                    if fetching {
                        try await fetchAndSettle()
                    } else if ask == nil, !unanswered { // with a question open, what to send depends on the answer
                        do { try await send() } catch let error as ApiError where error.status == 409 {
                            (again, fetchNext) = (true, true) // another device got in first: see what it did
                        }
                    }
                } while again && session.userId == userId
            } catch {
                // No signal: tried again at the next change, or on coming back
            }
            busy = false
            isChecked = true
        }
    }

    private func send() async throws {
        guard let draft = workouts?.draft, session.userId == userId else { return }
        struct Body: Encodable { var clientId: String, version: Int, body: String }
        struct Saved: Decodable { var version: Int }
        let was = agreed(draft.clientId), text = draft.text
        guard was?.body != text else { return }
        let answer = try await session.send("PUT", "/me/draft", Body(clientId: draft.clientId, version: was?.version ?? 0, body: text))
        let saved: Saved = try Api.read(answer)
        // Unless it was finished or discarded while it was on its way
        if workouts?.draft?.clientId == draft.clientId {
            Kept.write(Agreed(id: draft.clientId, version: saved.version, body: text, elsewhere: was?.elsewhere ?? false), agreedFile)
        }
    }

    // This phone goes on with `draft`, made from the server's `found`
    private func take(_ draft: Draft, _ found: Found.Kept, elsewhere: Bool) {
        workouts?.replaceDraft(draft)
        let theirs = Draft(text: found.body)?.text ?? found.body // as this phone writes it, to tell what changes here
        Kept.write(Agreed(id: found.clientId, version: found.version, body: theirs, elsewhere: elsewhere), agreedFile)
    }

    private func end(_ note: String) {
        workouts?.replaceDraft(nil)
        ended()
        (self.note, ask) = (note, nil)
    }

    private func fetchAndSettle() async throws {
        guard let workouts, session.userId == userId else { return }
        let had = workouts.draft?.clientId
        var found: Found = try await session.get("/me/draft?have=\(had ?? "")")
        // Finished here and not uploaded yet: that first, and its upload asks again. One the server refused is
        // still here to open and fix, so it's not in progress any more
        if let draft = found.draft, let waiting = workouts.waiting(draft.clientId) {
            guard waiting.refused != nil else { return workouts.send() }
            try await session.delete("/me/draft/\(draft.clientId)")
            found.draft = nil
        }
        let gone = gone
        if let draft = found.draft, gone.contains(draft.clientId) {
            try await session.delete("/me/draft/\(draft.clientId)")
            found.draft = nil
        }
        guard session.userId == userId else { return }
        // Another workout started here meanwhile: ask afresh
        guard workouts.draft?.clientId == had else { return (again, fetchNext) = (true, true) }
        if !gone.isEmpty { Kept.remove(goneFile) }

        let mine = workouts.draft, theirs = found.draft.flatMap { Draft(text: $0.body) }
        if found.draft != nil, theirs == nil { return } // from a newer website: left alone
        let was = agreed(mine?.clientId), base = was.flatMap { Draft(text: $0.body) }
        let answer = Draft.decide(mine: mine, base: base, theirs: theirs, ended: found.finished || found.discarded)
        if answer != .late, answer != .two { ask = nil }

        switch answer {
        case .nothing: break
        case .take: take(theirs!, found.draft!, elsewhere: true)
        case .two: ask = .two(mine: mine!, theirs: theirs!, found: found.draft!)
        case .late: ask = .late(name: mine!.name, finished: found.finished, sets: mine!.ticks(since: base).count)
        case .end:
            let name = mine!.name.isEmpty ? String(localized: "Your workout") : mine!.name
            end(found.finished ? String(localized: "\(name) was finished on another device. It’s in History.") : String(localized: "\(name) was discarded on another device."))
            if let theirs { take(theirs, found.draft!, elsewhere: true) }
        case .same:
            if was?.version != found.draft!.version {
                let next = was?.body == mine!.text ? theirs! : mine!.merged(with: theirs!, base: base)
                let more = next.sets.filter(\.done).count - mine!.sets.filter(\.done).count
                take(next, found.draft!, elsewhere: was?.elsewhere ?? false)
                if more > 0 { toast = more == 1 ? String(localized: "1 set added from another device") : String(localized: "\(more) sets added from another device") }
            }
            try await send()
        case .replace, .send:
            if answer == .replace { try await session.delete("/me/draft/\(theirs!.clientId)") }
            ended() // the server doesn't have it: it goes as a new one
            try await send()
        }
    }

    // MARK: The member's answers

    // Two workouts in progress: goes on with one, and the other is saved with the sets ticked in it
    func pick(theirs: Bool) {
        guard case .two(let asked, let other, let found) = ask, let workouts else { return }
        let mine = workouts.draft ?? asked // as it is now, with anything done since the question came up
        let saved = theirs ? mine : other
        guard workouts.queue(saved) else { return }
        ask = nil
        if theirs { take(other, found, elsewhere: true) }
        toast = String(localized: "\(saved.name.isEmpty ? String(localized: "Workout") : saved.name) is in History")
        fetch()
    }

    // It ended on another device, with sets ticked here that weren't in it
    func settleLate(keep: Bool) {
        guard case .late(_, _, let count) = ask, let workouts, var mine = workouts.draft else { return }
        if keep {
            let fresh = Set(mine.ticks(since: agreed(mine.clientId).flatMap { Draft(text: $0.body) }).map(\.id))
            mine.clientId = newId()
            for i in mine.exercises.indices { mine.exercises[i].sets.removeAll { !fresh.contains($0.id) } }
            guard workouts.queue(mine) else { return }
        }
        end(!keep ? "" : count == 1 ? String(localized: "1 set saved to History.") : String(localized: "\(count) sets saved to History."))
        fetch()
    }

    // Closed without an answer: asked again next time they come back to the app
    func askLater() { (ask, unanswered) = (nil, true) }
}
