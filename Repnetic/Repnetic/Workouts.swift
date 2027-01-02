import Foundation
import Observation

// Small files kept on this phone, so a dead battery or no signal loses nothing
enum Kept {
    private static func file(_ name: String) -> URL { URL.applicationSupportDirectory.appending(path: "\(name).json") }

    static func read<T: Decodable>(_ type: T.Type, _ name: String) -> T? {
        guard let data = try? Data(contentsOf: file(name)) else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    // False when the phone is full
    @discardableResult static func write(_ value: some Encodable, _ name: String) -> Bool {
        do {
            try FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
            try JSONEncoder().encode(value).write(to: file(name), options: .atomic)
            return true
        } catch {
            return false
        }
    }

    static func remove(_ name: String) { try? FileManager.default.removeItem(at: file(name)) }

    // Every file of a member who deleted their account, and their settings
    static func removeAll(of userId: String) {
        for file in (try? FileManager.default.contentsOfDirectory(at: .applicationSupportDirectory, includingPropertiesForKeys: nil)) ?? []
        where file.lastPathComponent.hasSuffix("-\(userId).json") { try? FileManager.default.removeItem(at: file) }
        for key in ["first-day", "skips-target"] { UserDefaults.standard.removeObject(forKey: "\(key)-\(userId)") }
    }
}

struct Routine: Codable, Equatable, Identifiable {
    struct Item: Codable, Equatable {
        var exerciseId: Int
        var name: String
        var equipment: String?
        var sets: Int
        var reps: Int?
        var weightKg: Double?
        var rir: Int?
        var supersetWithNext: Bool
    }

    static let free = 3 // as many of their own as a free member keeps; the API checks it too

    var id: Int
    var name: String
    var exercises: [Item]
    var fromPt: Bool

    // Its exercises in a list: the first, and how many more, as its buttons leave a narrow column
    var summary: String {
        guard let first = exercises.first?.name else { return String(localized: "Its exercises were deleted.") }
        return exercises.count == 1 ? first : String(localized: "\(first) and \(exercises.count - 1) more")
    }
}

// POST and PUT /routines
struct NewRoutine: Encodable, Equatable {
    struct Item: Codable, Equatable {
        var exerciseId: Int
        var sets: Int
        var reps: Int?
        var weightKg: Double?
        var rir: Int?
        var supersetWithNext = false
    }

    var name: String
    var exercises: [Item]
    var clientId: String? // one being made: the server makes it once, however many times it's sent
}

struct PastWorkout: Codable, Equatable, Identifiable {
    var id: Int
    var name: String
    var date: Date
    var durationSec: Int?
    var sets: Int
}

// GET /workouts/{id}
struct WorkoutDetail: Codable, Equatable, Identifiable {
    struct Exercise: Codable, Equatable {
        var exerciseId: Int
        var name: String
        var equipment: String?
        var supersetWithNext: Bool
        var notes: String?
        var sets: [SentWorkout.Logged]
    }

    var id: Int
    var name: String
    var date: Date
    var notes: String?
    var durationSec: Int?
    var sets: Int
    var exercises: [Exercise]

    // Weight times reps over every working set, with the body weight on a bodyweight one
    var volumeKg: Double {
        exercises.flatMap(\.sets).filter { $0.type != .warmup }.reduce(0) { $0 + ($1.weightKg + ($1.bodyWeightKg ?? 0)) * Double($1.reps) }
    }

    // A routine of its exercises, aiming for the numbers of each one's first working set
    var asRoutine: NewRoutine {
        NewRoutine(name: name, exercises: exercises.map { e in
            let working = e.sets.filter { $0.type != .warmup && $0.side != "R" }, first = working.first
            return .init(
                exerciseId: e.exerciseId, sets: min(20, max(1, working.count)), reps: first?.reps, weightKg: first?.weightKg,
                rir: first?.rir, supersetWithNext: e.supersetWithNext)
        })
    }
}

struct LibraryExercise: Codable, Equatable, Identifiable {
    var id: Int
    var name: String
    var equipment: String?
    var primaryMuscles: [String]
    var secondaryMuscles: [String]
    var mine: Bool? // the member's own
    var howTo: Bool? // has steps to read, with Plus
}

// POST and PUT /me/exercises
struct NewExercise: Encodable {
    var name: String
    var equipment: String?
    var primaryMuscles, secondaryMuscles: [String]
}

// GET /me/muscles
struct MuscleSets: Codable, Equatable {
    var muscle: String
    var sets: Double
}

// A PT asking to coach the member
struct Invite: Decodable, Equatable, Identifiable {
    var id: Int
    var name: String
}

// A finished workout that hasn't reached the server. `refused`: why the server won't take it
struct Waiting: Queued, Equatable {
    var workout: SentWorkout
    var draft: Draft // as the screen had it, to open again and fix
    var refused: String?

    var body: SentWorkout { workout }
    var clientId: String { workout.clientId }
}

// One member's workouts: the one in progress, the finished ones still to send, and the lists to start
// from. All kept on the phone under the member's id, so on a shared phone nobody sends another's
@Observable
final class Workouts {
    private(set) var draft: Draft? { didSet { if draft?.rest != oldValue?.rest { Alerts.rest(draft?.rest?.ends) } } }
    private(set) var editing: Draft? // a saved one open for changes. Never kept, so it can't replace the one in progress
    private(set) var editedFrom = AppTab.home // where it was opened, to go back to
    private(set) var routines: [Routine]?
    private(set) var history: [PastWorkout]? // newest first, a page of 200 at a time
    private(set) var hasMore = false // there may be older ones
    private(set) var days: Set<String>? // every day with a workout, not only the loaded ones
    var fillsToday = false // the first of today was just finished, which Home is yet to show
    private(set) var muscles: [MuscleSets]? // the last 7 days
    private(set) var invites: [Invite]?
    private(set) var library: [LibraryExercise]
    private(set) var phoneFull = false
    private(set) var sync: DraftSync! // set as soon as this is

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let userId: String
    @ObservationIgnored private var details: [Int: WorkoutDetail] = [:]
    @ObservationIgnored private lazy var outbox = Outbox<Waiting>(session, file: "outbox", path: "/workouts") { [weak self] in
        Task { try? await self?.loadLists() }
        self?.sync.fetch()
    }

    init(_ session: Session) {
        self.session = session
        userId = session.userId
        draft = Kept.read(Draft.self, "draft-\(session.userId)")
        routines = Kept.read([Routine].self, "routines-\(session.userId)")
        history = Kept.read([PastWorkout].self, "history-\(session.userId)")
        days = Kept.read(Set<String>.self, "days-\(session.userId)")
        muscles = Kept.read([MuscleSets].self, "muscles-\(session.userId)")
        library = Kept.read([LibraryExercise].self, "library-\(session.userId)") ?? []
        sync = DraftSync(session, self)
    }

    var plus: Bool { session.account?.plus == true }

    // MARK: The lists

    // Each keeps what it had when there's no signal
    func loadLists() async throws {
        let unsent = outbox.waiting.map { Day.of($0.workout.date) } // the server may answer without them
        async let routines: [Routine] = session.get("/routines")
        async let page: [PastWorkout] = session.get("/workouts")
        async let started: [Date]? = try? session.get("/me/workout-days")
        async let muscles: [MuscleSets]? = try? session.get("/me/muscles?days=7")
        let (gotRoutines, gotPage) = try await (routines, page)
        self.routines = gotRoutines
        // Older pages already on screen stay, unless one of the newest changed
        if let history, history.count > gotPage.count, Array(history.prefix(gotPage.count)) == gotPage {} else {
            (history, hasMore) = (gotPage, gotPage.count == 200)
        }
        details = [:] // changed on another device, maybe
        if let started = await started { days = Set(started.map(Day.of) + unsent) }
        if let muscles = await muscles { self.muscles = muscles }
        Kept.write(gotRoutines, "routines-\(userId)")
        Kept.write(gotPage, "history-\(userId)")
        Kept.write(days, "days-\(userId)")
        Kept.write(self.muscles, "muscles-\(userId)")
    }

    func loadOlder() async throws {
        let page: [PastWorkout] = try await session.get("/workouts?offset=\(history?.count ?? 0)")
        // One saved meanwhile shifts the pages, which would repeat one
        history = (history ?? []) + page.filter { new in !(history ?? []).contains { $0.id == new.id } }
        hasMore = page.count == 200
    }

    func loadLibrary() async throws {
        do {
            library = try await session.get("/exercises", timeout: library.isEmpty ? 20 : 4)
            Kept.write(library, "library-\(userId)")
        } catch where !library.isEmpty {}
    }

    // The member's own exercise. `id` nil: a new one
    func saveMine(_ exercise: NewExercise, id: Int?) async throws {
        try await session.send(id == nil ? "POST" : "PUT", id.map { "/me/exercises/\($0)" } ?? "/me/exercises", exercise)
        try? await loadLibrary() // saved, so a list that won't load is no failure
    }

    func deleteMine(_ id: Int) async throws {
        try await session.delete("/me/exercises/\(id)")
        library.removeAll { $0.id == id }
        Kept.write(library, "library-\(userId)")
        try? await loadLists() // it's out of any routine it was in
    }

    func recentExercises() async -> [Int] { (try? await session.get("/me/exercises/recent")) ?? [] }

    func steps(_ exerciseId: Int) async throws -> [String] {
        struct HowTo: Decodable { var steps: [String] }
        return (try await session.get("/exercises/\(exerciseId)/how-to") as HowTo).steps
    }

    func loadInvites() async {
        struct Coach: Decodable { var invites: [Invite] }
        if let coach: Coach = try? await session.get("/me/coach") { invites = coach.invites }
    }

    func answer(_ invite: Invite, accept: Bool) async throws {
        try await session.send("POST", "/me/coach/\(invite.id)/\(accept ? "accept" : "decline")", [String: String]())
        await loadInvites()
    }

    // MARK: Routines

    // `id` nil: a new one
    func saveRoutine(_ routine: NewRoutine, id: Int? = nil) async throws {
        try await session.send(id == nil ? "POST" : "PUT", id.map { "/routines/\($0)" } ?? "/routines", routine)
        try? await loadLists() // saved, so a list that won't load is no failure
    }

    func deleteRoutine(_ id: Int) async throws {
        try await session.delete("/routines/\(id)")
        routines?.removeAll { $0.id == id }
        Kept.write(routines, "routines-\(userId)")
    }

    // How many more routines they may keep. A PT's come on top of a free member's own
    var routinesLeft: Int { plus ? .max : max(0, Routine.free - (routines ?? []).filter { !$0.fromPt }.count) }

    // MARK: A finished workout

    func detail(_ id: Int) async throws -> WorkoutDetail {
        if let had = details[id] { return had }
        let detail: WorkoutDetail = try await session.get("/workouts/\(id)")
        details[id] = detail
        return detail
    }

    func delete(_ id: Int) async throws {
        try await session.delete("/workouts/\(id)")
        history?.removeAll { $0.id == id }
        try? await loadLists()
    }

    func edit(_ workout: WorkoutDetail, from tab: AppTab) { (editing, editedFrom) = (Draft(editing: workout, unit: Settings.unit), tab) }
    func stopEditing() { editing = nil }

    // Straight to the server, not the queue: it changes a saved workout, so it needs signal
    func saveEdit() async throws {
        guard let editing, let id = editing.editingId else { return }
        try await session.send("PUT", "/workouts/\(id)", editing.toSend())
        details[id] = nil
        self.editing = nil
        try? await loadLists()
    }

    // MARK: The workout on screen: the one in progress, or a saved one being changed

    var current: Draft? { editing ?? draft }

    func start() { begin(Draft(name: Draft.name(for: .now), unit: Settings.unit)) }
    func logPast() { begin(.newPast(Settings.unit)) }

    // Laid out with last time's sets, which are left blank when there's no signal
    func start(_ routine: Routine) async {
        await begin(name: routine.name, routine.exercises.map { e in
            WorkExercise(
                exerciseId: e.exerciseId, name: e.name, equipment: e.equipment, targetReps: e.reps, targetKg: e.weightKg, targetRir: e.rir,
                withNext: e.supersetWithNext, sets: (0..<max(1, e.sets)).map { _ in WorkSet() })
        })
    }

    // The same exercises with the same sets, warm-ups and sides too
    func repeatWorkout(_ workout: WorkoutDetail) async {
        await begin(name: workout.name, workout.exercises.map { e in
            WorkExercise(
                exerciseId: e.exerciseId, name: e.name, equipment: e.equipment, unilateral: e.sets.contains { $0.side != nil },
                withNext: e.supersetWithNext, sets: e.sets.map { WorkSet(side: $0.side, type: $0.type) })
        })
    }

    private func begin(name: String, _ exercises: [WorkExercise]) async {
        let found = await withTaskGroup(of: (Int, Bests).self) { group in
            for (i, e) in exercises.enumerated() { group.addTask { (i, await self.bests(e.exerciseId, reps: e.targetReps)) } }
            return await group.reduce(into: [Int: Bests]()) { $0[$1.0] = $1.1 }
        }
        begin(Draft(name: name, unit: Settings.unit, exercises: exercises.enumerated().map { i, e in with(e) { $0.bests = found[i] ?? Bests() } }))
    }

    private func begin(_ new: Draft) {
        guard draft == nil else { return }
        save(new)
        Task { await findBodyWeight() }
    }

    // Not once it's finished: a box still being typed in reports its text one last time
    func change(_ edit: (inout Draft) -> Void) {
        guard var next = current else { return }
        edit(&next)
        if editing != nil { editing = next } else { save(next) }
    }

    private func save(_ next: Draft) {
        draft = next
        phoneFull = !Kept.write(next, "draft-\(userId)")
        sync.changed()
    }

    // Changed or ended by what another device did
    func replaceDraft(_ next: Draft?) {
        if let next { phoneFull = !Kept.write(next, "draft-\(userId)") } else { Kept.remove("draft-\(userId)") }
        draft = next
    }

    // On screen at once; last time's sets come after it, as weak signal can hold them up
    func add(_ exercise: LibraryExercise) -> UUID {
        let new = WorkExercise(exerciseId: exercise.id, name: exercise.name, equipment: exercise.equipment)
        change { $0.exercises.append(new) }
        fillIn(new)
        return new.id
    }

    // It's a new one with an id of its own: the old one's sets ticked on another device meanwhile stay with it
    func swap(_ id: UUID, for exercise: LibraryExercise) -> UUID? {
        guard let i = current?.exercises.firstIndex(where: { $0.id == id }), let old = current?.exercises[i], !old.isStarted else { return nil }
        let new = old.swapped(for: exercise)
        change { $0.exercises[i] = new }
        fillIn(new)
        return new.id
    }

    private func fillIn(_ new: WorkExercise) {
        Task {
            var found = await bests(new.exerciseId, reps: nil)
            if let i = current?.exercises.firstIndex(where: { $0.id == new.id }) {
                if current?.past == true { found.next = nil } // advice for today
                change { $0.exercises[i].fillIn(found, rows: new.sets.count) }
            }
            await findBodyWeight()
        }
    }

    func bests(_ id: Int, reps: Int?) async -> Bests {
        (try? await session.get("/exercises/\(id)/best\(reps.map { "?reps=\($0)" } ?? "")", timeout: 4)) ?? Bests()
    }

    // A bodyweight exercise counts the member's latest weigh-in by the workout's own day
    func findBodyWeight() async {
        struct WeighIn: Decodable { var date: String, kg: Double }
        guard let draft = current, draft.bodyKg == nil, draft.exercises.contains(where: \.isBodyweight),
            let weights: [WeighIn] = try? await session.get("/me/weights"), let now = current, now.clientId == draft.clientId,
            now.bodyKg == nil, let last = weights.last(where: { $0.date <= Day.of(now.startedAt) }) else { return }
        change { $0.bodyKg = last.kg }
    }

    // Typed in on an exercise: today's weigh-in, unless the workout was another day
    func saveBodyWeight(_ kg: Double) async throws {
        struct Body: Encodable { var date: String, kg: Double }
        if current?.past == false { try await session.send("PUT", "/me/weights", Body(date: Day.today, kg: kg)) }
        change { $0.bodyKg = kg }
    }

    func discard() {
        guard let draft else { return }
        replaceDraft(nil)
        sync.discarded(draft.clientId)
    }

    // MARK: Sending finished ones

    // Into the queue before the draft goes, so it's never only in memory
    func finish() -> Bool {
        guard let draft, queue(draft) else { return false }
        let day = Day.of(draft.startedAt)
        fillsToday = day == Day.today && days?.contains(day) == false
        days?.insert(day)
        Kept.write(days, "days-\(userId)")
        replaceDraft(nil)
        sync.ended()
        return true
    }

    // Saves `draft`, whether or not it's the one in progress. False when the phone is full
    func queue(_ draft: Draft) -> Bool {
        phoneFull = !outbox.add(Waiting(workout: draft.toSend(), draft: draft))
        outbox.send()
        return !phoneFull
    }

    var refused: Waiting? { outbox.refused }
    var stillToSend: Int { outbox.waiting.count }
    // Or training now, or finished with no signal
    var trainedToday: Bool {
        days?.contains(Day.today) == true || (outbox.items.map(\.workout.date) + [draft?.startedAt].compactMap { $0 }).contains { Day.of($0) == Day.today }
    }
    func waiting(_ clientId: String) -> Waiting? { outbox.items.first { $0.clientId == clientId } }

    // Back on the workout screen, to fix what the server refused
    func reopen(_ item: Waiting) {
        guard draft == nil else { return }
        save(item.draft.asPast())
        drop(item)
    }

    func drop(_ item: Waiting) {
        outbox.drop(item)
        sync.forget(item.clientId)
    }
    func send() { outbox.send() }
}

// On this phone, as on the website
enum Settings {
    static let restChoices = [30, 45, 60, 90, 120, 180, 240, 300]
    static let waterChoices = [1500, 2000, 2500, 3000, 3500, 4000] // ml a day
    static let usualWater = 2000
    static let trainAt = 18 * 60, weighAt = 7 * 60 // minutes after midnight, as the website's reminders start

    static var unit: WeightUnit { WeightUnit(rawValue: UserDefaults.standard.string(forKey: "unit") ?? "") ?? .kg }
    static var weighInEvery: Int { UserDefaults.standard.object(forKey: "weigh-in-every") as? Int ?? 1 } // days
    static func often(_ days: Int) -> String {
        days == 1 ? String(localized: "Every day") : days == 7 ? String(localized: "Once a week") : String(localized: "Every \(days) days")
    }
    static var rest: Int { UserDefaults.standard.object(forKey: "rest") as? Int ?? 90 }
    static var showsRir: Bool { UserDefaults.standard.bool(forKey: "show-rir") }

    // The bar last used, and the biggest plate it was told to load
    static func bar(_ unit: WeightUnit) -> Double { UserDefaults.standard.object(forKey: "bar-\(unit.rawValue)") as? Double ?? unit.bars[0] }
    static func setBar(_ weight: Double, _ unit: WeightUnit) { UserDefaults.standard.set(weight, forKey: "bar-\(unit.rawValue)") }
    static func topPlate(_ unit: WeightUnit) -> Double { UserDefaults.standard.object(forKey: "top-plate-\(unit.rawValue)") as? Double ?? unit.plates[0] }
    static func setTopPlate(_ weight: Double, _ unit: WeightUnit) { UserDefaults.standard.set(weight, forKey: "top-plate-\(unit.rawValue)") }

    // An exercise's own rest, in seconds; 0 = the usual one
    static func ownRest(_ exerciseId: Int) -> Int { UserDefaults.standard.integer(forKey: "rest-\(exerciseId)") }
    static func setOwnRest(_ exerciseId: Int, _ seconds: Int) { UserDefaults.standard.set(seconds, forKey: "rest-\(exerciseId)") }
}
