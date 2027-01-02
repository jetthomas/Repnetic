import Foundation

// The workout in progress and its working-out: the website's rules (gym-web/src: Draft.jsx, workout.js,
// progression.js, units.js, supersets.js, plates.js, setLimits.js), so both save the same thing

enum WeightUnit: String, Codable, CaseIterable {
    case kg, lb

    private static let kgPerLb = 0.45359237

    // The API's kg as the number to show: lb to 0.1, kg to 0.01
    func from(kg: Double) -> Double {
        self == .lb ? (kg / Self.kgPerLb * 10).rounded() / 10 : (kg * 100).rounded() / 100
    }

    // Kept to the gram, so lb survive the round trip
    func toKg(_ weight: Double) -> Double {
        self == .lb ? (weight * Self.kgPerLb * 1000).rounded() / 1000 : weight
    }

    var plates: [Double] { self == .lb ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25] }
    var bars: [Double] { self == .lb ? [45, 35] : [20, 15] } // the usual one first
}

// 80.0 -> "80", 82.5 -> "82.5"
func plain(_ number: Double) -> String {
    number == number.rounded() && abs(number) < 1e9 ? String(Int(number)) : String(number)
}

enum SetType: String, Codable, CaseIterable {
    case warmup, drop, failure

    var letter: String { ["warmup": "W", "drop": "D", "failure": "F"][rawValue]! }
}

// A set as typed: `weight` is in the workout's unit. `kg` is the exact weight it was filled in from
struct WorkSet: Equatable, Identifiable {
    var id = UUID()
    var weight = ""
    var kg: Double?
    var reps = ""
    var rir = "" // reps in reserve, 0 to 10
    var done = false
    var doneAt: Date?
    var pr = false
    var side: String? // "L" or "R" of a one-sided exercise
    var type: SetType?

    var isBlank: Bool { self == WorkSet(id: id) }

    // A one-sided exercise's row as a left and a right one
    var pair: [WorkSet] { ["L", "R"].map { side in with(self) { $0.id = UUID(); $0.side = side } } }

    // An 80 kg set shown as 176.4 lb goes back as 80, not 80.014
    func exactKg(_ unit: WeightUnit) -> Double {
        if let kg, weight == plain(unit.from(kg: kg)) { return kg }
        return unit.toKg(Double(weight) ?? 0)
    }

    // What the API takes; anything else can't be ticked
    func isValid(_ unit: WeightUnit) -> Bool {
        guard let weight = Double(weight), let reps = Int(reps) else { return false }
        return (0...unit.from(kg: 1000)).contains(weight) && (1...1000).contains(reps)
    }
}

// One of last time's sets, from the API. Empty beside a warm-up put in since
struct LastSet: Codable, Equatable {
    var weightKg: Double?
    var reps: Int?
    var rir: Int?
    var side: String?
    var type: SetType?
}

struct NextLift: Codable, Equatable {
    var topKg: Double
    var up: Bool
}

// GET /exercises/{id}/best
struct Bests: Codable, Equatable {
    var e1rmKg: Double?
    var bodyweightReps: Int?
    var next: NextLift? // Plus only
    var previous: [LastSet] = []
}

struct WorkExercise: Equatable, Identifiable {
    var id = UUID() // this one's own: the same exercise can be in twice
    var exerciseId: Int
    var name: String
    var equipment: String?
    var targetReps: Int?
    var targetKg: Double?
    var targetRir: Int?
    var unilateral = false // a left and a right row for each set
    var withNext = false // in a superset with the one after it
    var notes = ""
    var bests = Bests()
    var plates: [Double]? // each side's, put on by hand
    var from: Int? // the exercise this one was swapped in for
    var sets = [WorkSet()]

    // The member's body weight is the load, and the weight box what's added to it
    var isBodyweight: Bool { equipment == "body only" }
    var isStarted: Bool { sets.contains(where: \.done) }

    func previous(_ j: Int) -> LastSet? { bests.previous.indices.contains(j) ? bests.previous[j] : nil }

    // "W", "D" or "F" for a typed set, else its number among the normal ones; both sides of a pair share it
    func label(_ j: Int) -> String {
        let set = sets[j]
        let number = sets[...j].filter { $0.type == nil && $0.side != "R" }.count
        return (set.type?.letter ?? String(number)) + (set.side ?? "")
    }

    // Plus: one step up from last time's heaviest set, or the same again
    func suggestion(_ unit: WeightUnit) -> NextLift? {
        guard let next = bests.next,
            !["body only", "bands", "exercise ball", "foam roll", "medicine ball"].contains(equipment ?? "") else { return nil }
        let step = unit == .lb ? unit.toKg(5) : ["dumbbell", "kettlebells"].contains(equipment ?? "") ? 2 : 2.5
        return NextLift(topKg: next.up ? ((next.topKg + step) * 1000).rounded() / 1000 : next.topKg, up: next.up)
    }

    // What ticking set j would log: what was typed, else today's target, else last time's
    func filled(_ j: Int, _ unit: WeightUnit, rir: Bool = false) -> WorkSet {
        var set = sets[j]
        let goal = set.type == .warmup ? nil : suggestion(unit)?.topKg ?? targetKg
        if set.weight.isEmpty, let kg = goal ?? previous(j)?.weightKg ?? (isBodyweight ? 0 : nil) {
            set.kg = kg
            set.weight = plain(unit.from(kg: kg))
        }
        if set.reps.isEmpty, let reps = previous(j)?.reps ?? targetReps { set.reps = String(reps) }
        if rir, set.rir.isEmpty, set.type != .warmup, let targetRir { set.rir = String(targetRir) }
        return set
    }

    // One more row: a left and a right one for a one-sided exercise
    mutating func addSet() {
        sets += unilateral ? WorkSet().pair : [WorkSet()]
    }

    // Last time's set goes with it, so the rows below keep their own
    mutating func removeSet(_ j: Int) -> (WorkSet, LastSet?) {
        (sets.remove(at: j), previous(j) == nil ? nil : bests.previous.remove(at: j))
    }

    mutating func putBack(_ set: WorkSet, _ last: LastSet?, at j: Int) {
        sets.insert(set, at: min(j, sets.count))
        if let last { bests.previous.insert(last, at: min(j, bests.previous.count)) }
    }

    // As many rows as last time, unless the member has started on the `rows` empty ones. One swapped in keeps
    // the workout's number of sets, none of them warm-ups
    mutating func fillIn(_ found: Bests, rows: Int = 1) {
        bests = found
        if from != nil { bests.previous.removeAll { $0.type == .warmup } }
        guard !bests.previous.isEmpty, sets.count == rows, sets.allSatisfy(\.isBlank) else { return }
        unilateral = bests.previous.contains { $0.side != nil }
        if from == nil {
            sets = bests.previous.map { WorkSet(side: $0.side, type: $0.type) }
        } else if unilateral {
            sets = sets.flatMap(\.pair)
        }
    }

    // A barbell's warm-ups before its first working set. None once that set or one before it is ticked
    func warmups(_ unit: WeightUnit) -> [(weight: Double, reps: Int)] {
        guard equipment == "barbell", let first = sets.firstIndex(where: { $0.type != .warmup }),
            !sets[...first].contains(where: \.done), let work = Double(filled(first, unit).weight) else { return [] }
        return Repnetic.warmups(to: work, bar: Settings.bar(unit), unit)
    }

    // In place of any warm-up rows already there. Each gets an empty "previous", so the working sets keep their own
    mutating func addWarmups(_ found: [(weight: Double, reps: Int)]) {
        let old = sets.firstIndex { $0.type != .warmup } ?? sets.count
        let rows = found.flatMap { weight, reps in
            let row = WorkSet(weight: plain(weight), reps: String(reps), type: .warmup)
            return unilateral ? row.pair : [row]
        }
        sets.replaceSubrange(0..<old, with: rows)
        bests.previous.replaceSubrange(0..<min(old, bests.previous.count), with: rows.map { LastSet(side: $0.side) })
    }

    // Each row becomes a left and a right one, or each pair one row again. Not once a set is ticked
    mutating func setUnilateral(_ on: Bool) {
        unilateral = on
        if on {
            sets = sets.flatMap(\.pair)
            bests.previous = bests.previous.flatMap { last in ["L", "R"].map { side in with(last) { $0.side = side } } }
        } else {
            sets = sets.filter { $0.side != "R" }.map { with($0) { $0.side = nil } }
            bests.previous = bests.previous.filter { $0.side != "R" }.map { with($0) { $0.side = nil } }
        }
    }

    // Another in this one's place: in its superset, and with as many sets. A warm-up isn't one, and a pair is one
    func swapped(for other: LibraryExercise) -> WorkExercise {
        let count = max(1, sets.filter { $0.type != .warmup && $0.side != "R" }.count)
        return WorkExercise(
            exerciseId: other.id, name: other.name, equipment: other.equipment, withNext: withNext,
            from: from ?? exerciseId, sets: (0..<count).map { _ in WorkSet() })
    }
}

func with<T>(_ value: T, _ change: (inout T) -> Void) -> T {
    var value = value
    change(&value)
    return value
}

struct Rest: Equatable {
    var from: Date
    var ends: Date
}

// The workout in progress, or one typed in afterwards
struct Draft: Equatable {
    var clientId = newId() // the server stores each once, however many times it's sent
    var name: String
    var startedAt = Date()
    var unit: WeightUnit
    var notes = ""
    var bodyKg: Double?
    var rest: Rest?
    var past = false // done earlier and typed in afterwards: a date and `minutes` instead of a running clock
    var minutes = ""
    var editingId: Int? // a saved workout open for changes. Never kept on the phone
    var exercises: [WorkExercise] = []

    var sets: [WorkSet] { exercises.flatMap(\.sets) }
    var unticked: Int { sets.filter { !$0.done && !($0.weight.isEmpty && $0.reps.isEmpty) }.count }

    // Beats the best before this workout and the working sets ticked in it so far
    func isPR(_ i: Int, _ j: Int) -> Bool {
        let e = exercises[i]
        guard e.sets[j].type != .warmup else { return false }
        func numbers(_ s: WorkSet) -> (kg: Double, reps: Int) {
            (s.exactKg(unit) + (e.isBodyweight ? bodyKg ?? 0 : 0), Int(s.reps) ?? 0)
        }
        func oneRepMax(_ s: (kg: Double, reps: Int)) -> Double { s.kg * (1 + Double(s.reps) / 30) }
        let set = numbers(e.filled(j, unit))
        let others = e.sets.indices.filter { $0 != j && e.sets[$0].done && e.sets[$0].type != .warmup }.map { numbers(e.sets[$0]) }
        if set.kg == 0 {
            guard let best = e.bests.bodyweightReps else { return false }
            return set.reps > max(best, others.filter { $0.kg == 0 }.map(\.reps).max() ?? 0)
        }
        guard let best = e.bests.e1rmKg, best > 0 else { return false } // a first time is no PR
        return oneRepMax(set) > max(best, others.map(oneRepMax).max() ?? 0)
    }

    // The exercise to have open once set j of exercise i is ticked: round its superset, one set of each
    func openAfter(_ i: Int, _ j: Int) -> Int {
        let sets = exercises[i].sets
        if j + 1 < sets.count, !sets[j + 1].done,
            sets[j].type == .warmup || sets[j + 1].side == "R" || sets[j + 1].type == .drop { return i }
        let ids = exercises.supersets
        return exercises.indices.map { (i + 1 + $0) % exercises.count }
            .first { k in ids[k] == ids[i] && exercises[k].sets.contains { !$0.done } } ?? i
    }

    static func name(for date: Date) -> String {
        // "Tuesday workout", so the history isn't a list of the same name
        String(localized: "\(date.formatted(.dateTime.weekday(.wide))) workout")
    }

    static func newPast(_ unit: WeightUnit, now: Date = .now) -> Draft {
        let start = now - 3600
        return Draft(name: name(for: start), startedAt: start, unit: unit, past: true, minutes: "60")
    }

    // When a past one was. Its name follows the date until it's changed, and so does the body weight,
    // except a saved workout's own
    mutating func happened(at date: Date, now: Date = .now) {
        let date = min(now, max(.init(timeIntervalSince1970: 0), date))
        if name == Self.name(for: startedAt) { name = Self.name(for: date) }
        if editingId == nil { bodyKg = nil }
        startedAt = date
    }

    // One the server refused, to fix: as a live one its clock would run from days ago. A new id, as the
    // old one is over on their other devices
    func asPast() -> Draft {
        var past = self
        let last = sets.compactMap(\.doneAt).max()
        (past.clientId, past.past, past.rest) = (newId(), true, nil)
        if !self.past { past.minutes = last.map { String(Int(($0.timeIntervalSince(startedAt) / 60).rounded())) } ?? "" }
        return past
    }

    // Only ticked sets, and only exercises with one
    func toSend() -> SentWorkout {
        let ids = exercises.supersets
        let kept = exercises.indices.filter { exercises[$0].sets.contains(where: \.done) }
        let lastTick = sets.filter(\.done).compactMap(\.doneAt).max() ?? startedAt
        let seconds = past ? (Int(minutes) ?? 0) * 60 : Int(lastTick.timeIntervalSince(startedAt).rounded())
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return SentWorkout(
            clientId: clientId, saveId: newId(), name: name.isEmpty ? String(localized: "Workout") : name,
            date: startedAt, notes: notes.trimmingCharacters(in: .whitespacesAndNewlines),
            durationSec: seconds > 0 ? min(86400, seconds) : nil,
            exercises: kept.enumerated().map { k, i in
                let e = exercises[i]
                return .init(
                    exerciseId: e.exerciseId, notes: e.notes.trimmingCharacters(in: .whitespacesAndNewlines),
                    supersetWithNext: k + 1 < kept.count && ids[kept[k + 1]] == ids[i],
                    sets: e.sets.filter(\.done).map {
                        .init(weightKg: $0.exactKg(unit), reps: Int($0.reps) ?? 0, rir: Int($0.rir), side: $0.side, type: $0.type,
                              bodyWeightKg: e.isBodyweight ? bodyKg : nil)
                    })
            })
    }
}

extension Draft {
    // A saved workout opened for changes: every set ticked, and the weights saved back as they were unless edited
    init(editing workout: WorkoutDetail, unit: WeightUnit) {
        self.init(
            name: workout.name, startedAt: workout.date, unit: unit, notes: workout.notes ?? "",
            bodyKg: workout.exercises.flatMap(\.sets).compactMap(\.bodyWeightKg).first, past: true,
            minutes: workout.durationSec.map { String(Int((Double($0) / 60).rounded())) } ?? "", editingId: workout.id,
            exercises: workout.exercises.map { e in
                WorkExercise(
                    exerciseId: e.exerciseId, name: e.name, equipment: e.equipment, unilateral: e.sets.contains { $0.side != nil },
                    withNext: e.supersetWithNext, notes: e.notes ?? "",
                    sets: e.sets.map {
                        WorkSet(
                            weight: plain(unit.from(kg: $0.weightKg)), kg: $0.weightKg, reps: String($0.reps),
                            rir: $0.rir.map { String($0) } ?? "", done: true, side: $0.side, type: $0.type)
                    })
            })
    }
}

// POST /workouts
struct SentWorkout: Codable, Equatable {
    struct Exercise: Codable, Equatable {
        var exerciseId: Int
        var notes: String
        var supersetWithNext: Bool
        var sets: [Logged]
    }
    struct Logged: Codable, Equatable {
        var weightKg: Double
        var reps: Int
        var rir: Int?
        var side: String?
        var type: SetType?
        var bodyWeightKg: Double?
    }

    var clientId: String
    var saveId: String? // tells this save sent twice from the same workout finished on two devices. None on an import
    var name: String
    var date: Date
    var notes: String
    var durationSec: Int?
    var exercises: [Exercise]
}

nonisolated func newId() -> String { UUID().uuidString.lowercased() }

// The fewest plates for each side of the bar, heaviest first
func platesEachSide(_ weight: Double, bar: Double, have: [Double]) -> [Double] {
    // Counted in 1.25 steps, so the decimals add up. Capped, as a set can't be over 1000 kg
    let steps = Int(min(1000, max(0, ((weight - bar) / 2 / 1.25 + 1e-9).rounded(.down))))
    let sizes = have.map { Int(($0 / 1.25).rounded()) }
    var fewest = [0] + Array(repeating: Int.max, count: steps)
    var last = Array(repeating: 0, count: steps + 1)
    for n in stride(from: 1, through: steps, by: 1) {
        for s in sizes where s <= n && fewest[n - s] != Int.max && fewest[n - s] + 1 < fewest[n] {
            fewest[n] = fewest[n - s] + 1
            last[n] = s
        }
    }
    var n = steps
    while fewest[n] == Int.max { n -= 1 }
    var side: [Double] = []
    while n > 0 {
        side.append(Double(last[n]) * 1.25)
        n -= last[n]
    }
    return side.sorted(by: >)
}

func loaded(_ side: [Double], bar: Double) -> Double { bar + 2 * side.reduce(0, +) }

// The plates for `weight` on the bar and up to the biggest plate last used. `chosen`: the ones put on by hand,
// while they still make it
func plates(for weight: Double, _ unit: WeightUnit, chosen: [Double]?) -> [Double] {
    let bar = Settings.bar(unit), top = Settings.topPlate(unit)
    if let chosen, loaded(chosen, bar: bar) == weight { return chosen }
    return platesEachSide(weight, bar: bar, have: unit.plates.filter { $0 <= top })
}

// The empty bar, then 40, 60 and 80% of the working weight, each as near under it as the plates make. One no heavier
// than the last, or not lighter than the working set, is left out
func warmups(to work: Double, bar: Double, _ unit: WeightUnit) -> [(weight: Double, reps: Int)] {
    [(0.0, 10), (0.4, 5), (0.6, 3), (0.8, 2)].reduce(into: []) { sets, step in
        let weight = loaded(platesEachSide(work * step.0, bar: bar, have: unit.plates), bar: bar)
        if weight < work, weight > sets.last?.weight ?? 0 { sets.append((weight, step.1)) }
    }
}

// What a weight box may hold: digits and one decimal mark. Phones in many places type a comma
func cleanWeight(_ text: String) -> String? {
    let text = text.replacingOccurrences(of: ",", with: ".")
    return text.isEmpty || text.wholeMatch(of: /[0-9]+\.?[0-9]*/) != nil ? text : nil
}

// 754 s -> "12:34"
func clock(_ seconds: TimeInterval) -> String {
    let s = max(0, Int(seconds.rounded()))
    return "\(s / 60):" + String(format: "%02d", s % 60)
}

enum BirthDate {
    // YYYY-MM-DD from the three boxes, or what's wrong with them. The API checks the age again
    static func check(day: String, month: String, year: String, today: Date = Date()) -> Result<String, ApiError> {
        guard !day.isEmpty, !month.isEmpty, !year.isEmpty else {
            return .failure(ApiError(message: String(localized: "Enter your date of birth.")))
        }
        let calendar = Calendar(identifier: .gregorian)
        let parts = DateComponents(calendar: calendar, year: Int(year), month: Int(month), day: Int(day))
        guard year.count == 4, let y = Int(year), y >= 1900, parts.isValidDate, let born = parts.date, born <= today else {
            return .failure(ApiError(message: String(localized: "Enter a real date, like 17 05 1990.")))
        }
        guard let old = calendar.date(byAdding: .year, value: 16, to: born), old <= today else {
            return .failure(ApiError(message: String(localized: "You need to be 16 or over to use Repnetic.")))
        }
        return .success(String(format: "%04d-%02d-%02d", y, Int(month) ?? 0, Int(day) ?? 0))
    }
}
