import Foundation

// What the website and the apps share (gym-web/src/appTraining.test.jsx writes training.json from it): the ready-made
// plans, what can stand in for an exercise, the one-sided ones and the body map
struct Training: Decodable {
    struct Goal: Decodable, Identifiable { var id, name: String, main, other: [Int] } // [sets, reps] for the big lifts, and the rest
    struct Choice: Decodable, Identifiable { var id, name: String }
    struct Days: Decodable, Identifiable { var id, name: String, splits: [Choice] }
    struct Plan: Decodable {
        struct Routine: Decodable { var name: String, exercises: [[String]] } // each exercise, then its substitutes
        var split, equipment: String
        var routines: [Routine]
    }
    typealias Shapes = [String: [[Double]]] // a muscle's outlines, each x, y, x, y

    var goals: [Goal]
    var days: [Days]
    var equipment: [Choice]
    var plans: [Plan]
    var standIns: [String: [String]]
    var oneSided: Set<String>
    var figure: [[Double]]
    var front, back: Shapes

    static let shared: Training = {
        let url = Bundle.main.url(forResource: "training", withExtension: "json")!
        return try! JSONDecoder().decode(Training.self, from: Data(contentsOf: url)) // a file of ours, read by a test
    }()

    // A member's own exercise isn't in the list: its name says it
    static func isOneSided(_ name: String) -> Bool {
        shared.oneSided.contains(name)
            || name.contains(/(?i)one[- ]?(arm|leg|hand)|single[- ]?(arm|leg|hand)|unilateral|lunge|split squat|step[- ]?up|pistol|bulgarian/)
    }

    // What to do in an exercise's place: the one it was itself swapped in for, so there's always a way back, then its substitutes
    static func standIns(for exercise: WorkExercise, in library: [LibraryExercise]) -> [LibraryExercise] {
        let names = shared.standIns[exercise.name] ?? []
        let found = [library.first { $0.id == exercise.from }] + names.map { name in library.first { $0.name == name && $0.mine != true } }
        return found.compactMap { $0 }.reduce(into: []) { list, e in
            if e.id != exercise.exerciseId, !list.contains(where: { $0.id == e.id }) { list.append(e) }
        }
    }

    // A ready-made plan's routines, for exercises this library has
    static func plan(goal: String, split: String, equipment: String, library: [LibraryExercise]) -> [PlannedRoutine] {
        guard let goal = shared.goals.first(where: { $0.id == goal }),
            let plan = shared.plans.first(where: { $0.split == split && $0.equipment == equipment }) else { return [] }
        let byName = Dictionary(library.filter { $0.mine != true }.map { ($0.name, $0) }, uniquingKeysWith: { a, _ in a })
        return plan.routines.map { routine in
            PlannedRoutine(name: named(routine.name), rows: routine.exercises.enumerated().compactMap { i, names in
                let options = names.compactMap { byName[$0] }
                guard let first = options.first else { return nil }
                let numbers = i < 2 ? goal.main : goal.other
                return RoutineRow(exerciseId: first.id, name: first.name, sets: String(numbers[0]), reps: String(numbers[1]), options: options)
            })
        }
        .filter { !$0.rows.isEmpty }
    }
}

struct PlannedRoutine: Equatable, Identifiable {
    var name: String
    var rows: [RoutineRow]
    var clientId = newId() // the server makes it once, however many times it's sent
    var id: String { name }
}

// An exercise of a routine as typed. Blank sets are 1, and the other blanks no target
struct RoutineRow: Equatable, Identifiable {
    var id = UUID()
    var exerciseId: Int
    var name: String
    var sets = "3"
    var reps = ""
    var weight = ""
    var kg: Double? // the exact weight it was filled in from
    var rir = ""
    var withNext = false
    var options: [LibraryExercise] = [] // what it can be swapped for in a ready-made plan

    static func rows(_ routine: Routine, _ unit: WeightUnit) -> [RoutineRow] {
        routine.exercises.map { e in
            RoutineRow(
                exerciseId: e.exerciseId, name: e.name, sets: String(e.sets), reps: e.reps.map { String($0) } ?? "",
                weight: e.weightKg.map { plain(unit.from(kg: $0)) } ?? "", kg: e.weightKg, rir: e.rir.map { String($0) } ?? "",
                withNext: e.supersetWithNext)
        }
    }

    func isValid(_ unit: WeightUnit) -> Bool { setsCheck.error == nil && repsCheck.error == nil && weightCheck(unit).error == nil && rirCheck.error == nil }

    var setsCheck: Check { Check(sets, 1...20, String(localized: "Sets must be 1 to 20.")) }
    var repsCheck: Check { Check(reps, 1...1000, String(localized: "Reps must be 1 to 1,000.")) }
    var rirCheck: Check { Check(rir, 0...10, String(localized: "RIR must be 0 to 10.")) }
    func weightCheck(_ unit: WeightUnit) -> Check {
        let max = unit.from(kg: 1000)
        return Check(weight, 0...max, String(localized: "Weight must be 0 to \(plain(max)) \(unit.rawValue)."))
    }
}

extension NewRoutine {
    init(name: String, rows: [RoutineRow], unit: WeightUnit, clientId: String? = nil) {
        self.init(name: name.trimmingCharacters(in: .whitespacesAndNewlines), exercises: rows.enumerated().map { i, row in
            Item(
                exerciseId: row.exerciseId, sets: Int(row.sets) ?? 1, reps: Int(row.reps),
                weightKg: row.weight.isEmpty ? nil : WorkSet(weight: row.weight, kg: row.kg).exactKg(unit),
                rir: Int(row.rir), supersetWithNext: row.withNext && i + 1 < rows.count)
        }, clientId: clientId)
    }
}

// MARK: A list with supersets in it: a workout's exercises, or a routine's

protocol Linkable: Identifiable { var withNext: Bool { get set } }
extension WorkExercise: Linkable {}
extension RoutineRow: Linkable {}

extension Array where Element: Linkable {
    // The number of each one's superset; linked ones share it
    var supersets: [Int] {
        indices.reduce(into: []) { ids, i in ids.append(i > 0 && self[i - 1].withNext ? ids[i - 1] : i) }
    }

    // The one before it stays linked only if this one was linked on too
    mutating func take(out i: Int) {
        let gone = remove(at: i)
        if i > 0 { self[i - 1].withNext = self[i - 1].withNext && gone.withNext }
    }

    // One place up (-1) or down (1). Inside a superset it swaps with its neighbour; at its edge the whole
    // superset moves past the next one, so moving never splits one up
    mutating func move(_ i: Int, by: Int) {
        let ids = supersets
        guard indices.contains(i + by) else { return }
        if ids[i] == ids[i + by] {
            swapAt(i, i + by)
            (self[i].withNext, self[i + by].withNext) = (self[i + by].withNext, self[i].withNext)
            return
        }
        let first = Swift.min(ids[i], ids[i + by]), second = Swift.max(ids[i], ids[i + by])
        let a = indices.filter { ids[$0] == first }.map { self[$0] }
        let b = indices.filter { ids[$0] == second }.map { self[$0] }
        replaceSubrange(first..<(first + a.count + b.count), with: b + a)
    }

    // The places in the list of each superset, or of one on its own
    var groups: [Range<Int>] {
        let ids = supersets
        return Set(ids).sorted().map { id in id..<(ids.lastIndex(of: id)! + 1) }
    }

    // Dragged: the superset one is in goes before the `at`th of the others
    mutating func land(_ id: Element.ID, at: Int) {
        guard let i = firstIndex(where: { $0.id == id }) else { return }
        var others = groups
        guard let from = others.firstIndex(where: { $0.contains(i) }) else { return }
        let mine = others.remove(at: from)
        others.insert(mine, at: Swift.min(at, others.count))
        self = others.flatMap { self[$0] }
    }
}

// Where what's held lands, `y` rows down the list of the others (how many rows each takes): the nearest gap, and
// the rows above it
func landing(_ y: Double, among others: [Int]) -> (at: Int, above: Int) {
    var best = (at: 0, above: 0), top = 0
    for (k, rows) in others.enumerated() {
        top += rows
        if abs(Double(top) - y) < abs(Double(best.above) - y) { best = (k + 1, top) }
    }
    return best
}

// MARK: What to suggest for a routine being made (gym-web/src/routineSuggestions.js, with its reasons)

enum Suggestions {
    private struct Part {
        var why: String
        var muscles: [String]
        var name = ""
        var not = ""
        var classics: [String]

        func fits(_ e: LibraryExercise) -> Bool {
            muscles.contains { e.primaryMuscles.contains($0) } && (name.isEmpty || matches(e.name, name)) && (not.isEmpty || !matches(e.name, not))
        }
    }

    private static func matches(_ text: String, _ pattern: String) -> Bool { text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }

    private static let days: [(day: String, muscles: [String], parts: [Part])] = [
        ("push", ["chest", "shoulders", "triceps"], [
            Part(why: "Chest press", muscles: ["chest"], name: "press|push-?up", not: "incline|decline", classics: ["Barbell Bench Press - Medium Grip", "Dumbbell Bench Press"]),
            Part(why: "Upper chest", muscles: ["chest"], name: "incline", classics: ["Barbell Incline Bench Press - Medium Grip", "Incline Dumbbell Press"]),
            Part(why: "Shoulder press", muscles: ["shoulders"], name: "press", classics: ["Dumbbell Shoulder Press", "Standing Military Press"]),
            Part(why: "Triceps", muscles: ["triceps"], classics: ["Triceps Pushdown", "Dips - Triceps Version"]),
            Part(why: "Side delts", muscles: ["shoulders"], name: "lateral raise", classics: ["Side Lateral Raise"]),
        ]),
        ("pull", ["lats", "middle back", "biceps", "traps"], [
            Part(why: "Vertical pull", muscles: ["lats"], name: "pull-?up|chin-?up|pulldown", classics: ["Pullups", "Wide-Grip Lat Pulldown"]),
            Part(why: "Row", muscles: ["lats", "middle back"], name: "row", classics: ["Bent Over Barbell Row", "Seated Cable Rows"]),
            Part(why: "Biceps", muscles: ["biceps"], classics: ["Barbell Curl", "Hammer Curls"]),
            Part(why: "Rear delts", muscles: ["shoulders"], name: "face pull|rear|reverse fly", classics: ["Face Pull", "Reverse Flyes"]),
        ]),
        ("leg", ["quadriceps", "hamstrings", "glutes", "calves", "adductors", "abductors"], [
            Part(why: "Squat", muscles: ["quadriceps"], name: "squat|leg press", classics: ["Barbell Squat", "Leg Press"]),
            Part(why: "Hip hinge", muscles: ["hamstrings", "glutes", "lower back"], name: "deadlift|good morning|hip thrust", classics: ["Romanian Deadlift", "Barbell Hip Thrust"]),
            Part(why: "Hamstring curl", muscles: ["hamstrings"], name: "curl", classics: ["Lying Leg Curls"]),
            Part(why: "Single leg", muscles: ["quadriceps", "glutes"], name: "lunge|split squat|step-?up", classics: ["Dumbbell Lunges"]),
            Part(why: "Calves", muscles: ["calves"], classics: ["Standing Calf Raises", "Seated Calf Raise"]),
        ]),
    ]

    // The combined days' parts, in the order to fill them: the big lifts first
    private static let combined = [
        "upper": ["Chest press", "Row", "Shoulder press", "Vertical pull", "Triceps", "Biceps", "Upper chest", "Side delts", "Rear delts"],
        "full body": ["Squat", "Chest press", "Row", "Hip hinge", "Shoulder press", "Vertical pull", "Single leg", "Biceps", "Triceps", "Calves"],
    ]

    private static let named = [
        ("full body", "full.?body"), ("upper", "\\bupper\\b"), ("lower", "\\blower\\b"), ("push", "\\bpush\\b"), ("pull", "\\bpull\\b"), ("leg", "\\blegs?\\b"),
    ]

    private static func parts(_ day: String) -> [Part] {
        if let why = combined[day] {
            let all = days.flatMap(\.parts)
            return why.compactMap { why in all.first { $0.why == why } }
        }
        return days.first { $0.day == (day == "lower" ? "leg" : day) }?.parts ?? []
    }

    // The kind of day the name says, else the one its exercises make
    private static func day(_ name: String, _ inRoutine: [LibraryExercise]) -> String? {
        if let day = named.first(where: { matches(name, $0.1) }) { return day.0 }
        let kinds = inRoutine.compactMap { e in
            (days.first { $0.parts.contains { $0.fits(e) } } ?? days.first { day in day.muscles.contains { e.primaryMuscles.contains($0) } })?.day
        }
        func count(_ day: String) -> Int { kinds.filter { $0 == day }.count }
        func balanced(_ a: Int, _ b: Int) -> Bool { a > 0 && b > 0 && max(a, b) <= 2 * min(a, b) }
        let (push, pull, leg) = (count("push"), count("pull"), count("leg"))
        if balanced(leg, push + pull) { return "full body" }
        if leg > push + pull { return "leg" }
        if balanced(push, pull) { return "upper" }
        return push > pull ? "push" : pull > 0 ? "pull" : nil
    }

    static func find(_ ids: [Int], library: [LibraryExercise], name: String) -> (day: String?, found: [(exercise: LibraryExercise, why: String)]) {
        let inRoutine = ids.compactMap { id in library.first { $0.id == id } }
        guard let day = day(name, inRoutine) else { return (nil, []) }
        var taken = Set(ids)
        var found: [(exercise: LibraryExercise, why: String)] = []
        for part in parts(day) where found.count < 4 && !inRoutine.contains(where: part.fits) {
            let classic = part.classics.lazy.compactMap { name in library.last { $0.name == name && !taken.contains($0.id) } }.first
            guard let pick = classic ?? library.filter({ part.fits($0) && !taken.contains($0.id) }).min(by: { ($0.name.count, $0.name) < ($1.name.count, $1.name) })
            else { continue }
            taken.insert(pick.id)
            found.append((pick, part.why))
        }
        return (day, found)
    }
}

// MARK: The dashboard's numbers

enum Week {
    // Monday to Sunday of the week `date` falls in, each at noon so a daylight-saving change can't shift the day
    static func days(_ date: Date = .now) -> [Date] {
        let day = Day.of(date), back = (Calendar(identifier: .gregorian).component(.weekday, from: date) + 5) % 7
        return (0..<7).compactMap { Day.date(Day.add($0 - back, to: day)) }
    }

    // Weeks in a row with a workout. This week only breaks the run once it's over
    static func streak(_ trained: Set<String>, today: Date = .now) -> Int {
        var monday = Day.of(days(today)[0])
        func trainedIn(_ monday: String) -> Bool { (0..<7).contains { trained.contains(Day.add($0, to: monday)) } }
        if !trainedIn(monday) { monday = Day.add(-7, to: monday) }
        var weeks = 0
        while trainedIn(monday) { (weeks, monday) = (weeks + 1, Day.add(-7, to: monday)) }
        return weeks
    }

    // A month in rows of 7, Monday first, with nil in the gaps
    static func month(_ day: Date) -> [Date?] {
        let calendar = Calendar(identifier: .gregorian), parts = calendar.dateComponents([.year, .month], from: day)
        let first = calendar.date(from: DateComponents(year: parts.year, month: parts.month, day: 1, hour: 12))!
        let count = calendar.range(of: .day, in: .month, for: first)!.count, lead = (calendar.component(.weekday, from: first) + 5) % 7
        let all = Array(repeating: nil, count: lead) + (0..<count).map { calendar.date(byAdding: .day, value: $0, to: first) }
        return all + Array(repeating: nil, count: (7 - all.count % 7) % 7)
    }

    // The last 7 days, today included
    static func totals(_ workouts: [PastWorkout], today: Date = .now) -> (workouts: Int, sets: Int, seconds: Int) {
        let to = Day.of(today), from = Day.add(-6, to: to)
        let recent = workouts.filter { (from...to).contains(Day.of($0.date)) }
        return (recent.count, recent.reduce(0) { $0 + $1.sets }, recent.reduce(0) { $0 + ($1.durationSec ?? 0) })
    }

    static func figures(_ workouts: [PastWorkout]) -> [(name: String, value: String)] {
        let week = totals(workouts)
        return [
            (String(localized: "Workouts"), String(week.workouts)), (String(localized: "Sets"), String(week.sets)),
            (String(localized: "time-taken", defaultValue: "Time"), week.seconds > 0 ? length(week.seconds) : "–"),
        ]
    }

    // How strongly the body map fills a muscle in: 10 sets a week or more is the reddest
    static func shade(_ sets: Double) -> Double { sets >= 10 ? 1 : sets >= 5 ? 0.7 : sets > 0 ? 0.4 : 0 }

    static func length(_ seconds: Int) -> String {
        guard seconds >= 30 else { return String(localized: "under 1 min") }
        let min = Int((Double(seconds) / 60).rounded())
        if min < 60 { return String(localized: "\(min) min") }
        return min % 60 == 0 ? String(localized: "\(min / 60) h") : String(localized: "\(min / 60) h \(min % 60) min")
    }
}

// The routine to do next: the first never done, else the one done longest ago. A workout counts for a routine when it has its name
func nextRoutine(_ routines: [Routine], _ workouts: [PastWorkout]) -> (routine: Routine, last: Date?)? {
    func key(_ name: String) -> String { name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
    let all = routines.filter { !$0.exercises.isEmpty }.map { r in (routine: r, last: workouts.first { key($0.name) == key(r.name) }?.date) }
    return all.first { $0.last == nil } ?? all.min { $0.last! < $1.last! }
}
