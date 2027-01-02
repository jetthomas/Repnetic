import Foundation
import Observation

// The Progress page's numbers and the weigh-ins: the website's rules (gym-web/src: insights.js, lifts.js, muscles.js,
// measurements.js and week.js), checked against it by StatsTests.swift

// MARK: Food next to training

// GET /me/insights: 16 weeks, this one last. `lifts` nil: not on Plus
struct Insights: Decodable {
    struct Week: Decodable {
        var week: String // its Monday
        var foodDays, workouts: Int
        var avgKcal, avgProteinG, sets: Double?

        fileprivate var counts: Bool { foodDays >= Insights.foodDays && workouts > 0 }
    }
    struct Lift: Decodable { var name: String, est1rmKg: [Double?] } // its best each week
    struct Pattern {
        struct Row { var label: String, weeks: Int, value: Double, text: String }
        var title, measure: String
        var rows: [Row] // the weeks with more, then the rest
    }

    static let weeks = 6 // that count before there's a pattern to look for
    private static let foodDays = 4 // a week counts with food on this many days and a workout
    private static let eachSide = 3 // of a comparison, or one odd week decides it

    var weeks: [Week]
    var lifts: [Lift]?
    var profile: Profile?

    // This week waits until it's over: half a week of sets would look like a bad week
    var good: Int { weeks.dropLast().filter(\.counts).count }

    // What this week has, and what it still needs before it counts
    var thisWeek: String {
        guard let w = weeks.last else { return "" }
        if w.counts { return String(localized: "This week has enough food and a workout. It counts once the week is over.") }
        if w.foodDays == 0, w.workouts == 0 { return String(localized: "This week counts once it has food on \(Self.foodDays) days and a workout.") }
        let short = Self.foodDays - w.foodDays
        let has = [
            w.foodDays > 0 ? w.foodDays == 1 ? String(localized: "food on 1 day") : String(localized: "food on \(w.foodDays) days") : nil,
            w.workouts > 0 ? w.workouts == 1 ? String(localized: "1 workout") : String(localized: "\(w.workouts) workouts") : nil,
        ].compactMap { $0 }
        let needs = [
            short > 0 ? short == 1 ? String(localized: "1 more day of food") : String(localized: "\(short) more days of food") : nil,
            w.workouts == 0 ? String(localized: "one workout") : nil,
        ].compactMap { $0 }
        let need = needs.formatted(.list(type: .and))
        return String(localized: "This week has \(has.formatted(.list(type: .and))). \(need.prefix(1).uppercased() + need.dropFirst()) and it counts.")
    }

    // The middle value to the nearest `step`: a round number to read, and weeks much the same end up on one side of it
    private static func middle(_ numbers: [Double], _ step: Double) -> Int {
        let sorted = numbers.sorted(), n = sorted.count
        guard n > 0 else { return 0 }
        return Int(((sorted[n / 2] + sorted[(n - 1) / 2]) / 2 / step).rounded() * step)
    }

    // `value`'s average in the weeks `isMore` picks, then in the rest. nil without enough of both
    private static func compare<T>(_ weeks: [T], _ isMore: (T) -> Bool, _ value: (T) -> Double) -> [(weeks: Int, value: Double)]? {
        let sides = [weeks.filter(isMore), weeks.filter { !isMore($0) }]
        guard sides.allSatisfy({ $0.count >= eachSide }) else { return nil }
        return sides.map { ($0.count, $0.map(value).reduce(0, +) / Double($0.count)) }
    }

    // Up to three. It only says "in weeks you…", never that one caused the other, and only where eating or logging more
    // went with training better: it isn't here to tell anyone to eat less
    func patterns(_ unit: WeightUnit) -> [Pattern] {
        let good = weeks.enumerated().dropLast().filter(\.element.counts)
        var found: [Pattern] = []
        func add(_ title: String, _ measure: String, _ labels: [String], _ sides: [(weeks: Int, value: Double)], _ text: (Double) -> String) {
            found.append(Pattern(title: title, measure: measure, rows: zip(labels, sides).map { .init(label: $0, weeks: $1.weeks, value: $1.value, text: text($1.value)) }))
        }

        let protein = profile.flatMap { Targets($0) }?.proteinG ?? Self.middle(good.map { $0.element.avgProteinG ?? 0 }, 5)
        for lift in (lifts ?? []).prefix(3) {
            // How much it moved since the last week that had it, a week
            let moved = good.compactMap { i, w -> (protein: Double, change: Double)? in
                guard lift.est1rmKg.indices.contains(i), let now = lift.est1rmKg[i],
                    let before = lift.est1rmKg[..<i].lastIndex(where: { $0 != nil }), let then = lift.est1rmKg[before] else { return nil }
                return (w.avgProteinG ?? 0, (now - then) / Double(i - before))
            }
            // It has to have gone up, not only dropped more slowly, and by enough to be worth saying
            guard let sides = Self.compare(moved, { $0.protein >= Double(protein) }, \.change), sides[0].value > 0, sides[0].value - sides[1].value >= 0.25 else { continue }
            add(String(localized: "\(lift.name) went up faster in weeks you averaged \(protein) g or more protein"),
                String(localized: "Estimated one-rep max, average change a week"),
                [String(localized: "\(protein) g or more"), String(localized: "Under \(protein) g")], sides) { kg in
                    let change = tenth(unit.from(kg: kg))
                    return "\(change > 0 ? "+" : change < 0 ? "−" : "")\(abs(change).formatted(.number.precision(.fractionLength(1))))\u{a0}\(unit.rawValue)"
                }
            break // the one they do most is enough
        }

        func addSets(_ title: String, _ labels: [String], _ isMore: (Week) -> Bool) {
            guard let sides = Self.compare(good.map(\.element), isMore, { $0.sets ?? 0 })?.map({ (weeks: $0.weeks, value: $0.value.rounded()) }),
                sides[0].value > sides[1].value * 1.05 else { return }
            add(title, String(localized: "Working sets, average a week"), labels, sides) { n in
                Int(n) == 1 ? String(localized: "1\u{a0}set") : String(localized: "\(Int(n))\u{a0}sets")
            }
        }
        let kcal = Self.middle(good.map { $0.element.avgKcal ?? 0 }, 50), kcalText = kcal.formatted(), days = Self.foodDays
        addSets(
            String(localized: "You did more sets in weeks you averaged \(kcalText) kcal or more"),
            [String(localized: "\(kcalText) or more"), String(localized: "Under \(kcalText)")]) { $0.avgKcal ?? 0 >= Double(kcal) }
        addSets(
            String(localized: "You trained more in weeks you logged food on \(days + 1) or more days"),
            [String(localized: "\(days + 1) days or more"), String(localized: "\(days) days")]) { $0.foodDays > days }
        return found
    }

    // Each lift's best in each of the last 12 weeks it was done. One done in a single week has no trend yet
    func trends(_ unit: WeightUnit) -> [LiftTrend] {
        (lifts ?? []).map { lift in
            LiftTrend(name: lift.name, points: lift.est1rmKg.suffix(LiftTrend.weeks).enumerated().compactMap { i, kg in
                let value = Int(unit.from(kg: kg ?? 0).rounded())
                return value > 0 ? LinePoint(i: i, value: value) : nil
            })
        }
        .filter { $0.points.count > 1 }
    }
}

struct LinePoint: Equatable { var i, value: Int }

struct LiftTrend {
    static let weeks = 12
    var name: String
    var points: [LinePoint]

    func change(_ unit: WeightUnit) -> String { moved(Double(points.last!.value - points[0].value), unit.rawValue) }
}

// "Up 1.5 cm", "Down 3 kg", "No change"
func moved(_ by: Double, _ unit: String) -> String {
    by == 0 ? String(localized: "No change") : by > 0 ? String(localized: "Up \(plain(by)) \(unit)") : String(localized: "Down \(plain(-by)) \(unit)")
}

// To 0.1, half up as the website's Math.round does
func tenth(_ n: Double) -> Double { (n * 10 + 0.5).rounded(.down) / 10 }

// MARK: Records and the year

// GET /me/records: the best on each exercise. One of `est1rmKg` and `reps`, which is for sets with no weight added
struct Record: Decodable, Identifiable {
    struct Heaviest: Decodable { var weightKg: Double, reps: Int, at: Date }
    var exerciseId: Int
    var name: String
    var equipment: String?
    var at: Date
    var est1rmKg: Double?
    var reps: Int?
    var beatEarlier: Bool
    var heaviest: Heaviest?
    var id: Int { exerciseId }

    func isNew(_ now: Date = .now) -> Bool { beatEarlier && now.timeIntervalSince(at) < 7 * 24 * 3600 }
}

// GET /exercises/{id}/progress: the best in each of the last 50 workouts with it
struct Best: Decodable { var at: Date, est1rmKg: Double, reps: Int? }

// GET /me/year
struct YearReview: Decodable {
    struct Lift: Decodable { var name: String, est1rmKg: Double }
    static let enough = 5 // workouts in a year before there's a picture worth sharing
    static let carKg = 1500.0

    var workouts, records: [Date]
    var durationSec: Int
    var volumeKg: Double
    var lifts: [Lift]
    var muscle: String?
}

extension Week {
    // The most weeks in a row with one of these days in them
    static func longestStreak(_ trained: Set<String>) -> Int {
        var best = 0, run = 0, last: String?
        for monday in Set(trained.compactMap { Day.date($0).map { Day.of(days($0)[0]) } }).sorted() {
            run = last.map { Day.add(7, to: $0) } == monday ? run + 1 : 1
            (best, last) = (max(best, run), monday)
        }
        return best
    }
}

// MARK: Muscles

enum Muscle {
    static let all = [
        "abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms", "glutes", "hamstrings", "lats", "lower back", "middle back",
        "neck", "quadriceps", "shoulders", "traps", "triceps",
    ]
    // Shown even at 0 sets, so a skipped one stands out. The small ones show only once trained
    private static let major: Set = ["chest", "lats", "middle back", "shoulders", "biceps", "triceps", "quadriceps", "hamstrings", "glutes", "calves", "abdominals"]
    static let target = 10.0...20.0 // hard sets a week most lifters grow best on

    // Sets in `days` as sets a week, to the nearest half, most first
    static func aWeek(_ rows: [MuscleSets], days: Int) -> [MuscleSets] {
        var sets = Dictionary(uniqueKeysWithValues: major.map { ($0, 0.0) })
        for r in rows { sets[r.muscle] = (r.sets * 14 / Double(days)).rounded() / 2 }
        return sets.map { MuscleSets(muscle: $0.key, sets: $0.value) }.sorted { ($1.sets, $0.muscle) < ($0.sets, $1.muscle) }
    }

    static func note(_ sets: Double) -> String {
        sets < target.lowerBound ? String(localized: "\(plain(target.lowerBound - sets)) to go") : sets > target.upperBound ? String(localized: "Over 20") : String(localized: "On target")
    }
}

// MARK: Weight and body measurements

struct WeighIn: Codable, Equatable, Identifiable {
    var date: String
    var kg: Double
    var id: String { date }
}

// Always stored in cm. Members who weigh in lb see inches
struct Tape: Codable, Equatable {
    enum Part: String, Codable, CaseIterable {
        case waist, chest, hips, arm, thigh

        var name: String {
            switch self {
            case .waist: String(localized: "Waist")
            case .chest: String(localized: "Chest")
            case .hips: String(localized: "Hips")
            case .arm: String(localized: "Arm")
            case .thigh: String(localized: "Thigh")
            }
        }
    }
    enum Unit: String, Decodable {
        case cm, `in`

        init(_ weight: WeightUnit) { self = weight == .lb ? .in : .cm }
        func from(cm: Double) -> Double { self == .in ? tenth(cm / 2.54) : (cm * 100).rounded() / 100 }
        func toCm(_ n: Double) -> Double { self == .in ? (n * 254).rounded() / 100 : n }

        // In inches the ends are rounded inwards, so a number in range is never just outside it once it's cm
        func check(_ text: String) -> Check {
            let per = self == .in ? 2.54 : 1, low = (10 / per * 10).rounded(.up) / 10, high = (300 / per * 10).rounded(.down) / 10
            return Check(text, low...high, String(localized: "A measurement must be \(plain(low)) to \(plain(high)) \(rawValue)."))
        }
    }

    var date: String
    var part: Part
    var cm: Double

    // Each part measured, its first and its latest. `list` is oldest first
    static func byPart(_ list: [Tape]) -> [(part: Part, first: Tape, last: Tape)] {
        Part.allCases.compactMap { part in
            let own = list.filter { $0.part == part }
            return own.isEmpty ? nil : (part, own[0], own.last!)
        }
    }

    func change(from first: Tape, _ unit: Unit) -> String { moved(tenth(unit.from(cm: cm) - unit.from(cm: first.cm)), unit.rawValue) }
}

// MARK: What was last loaded, so a page opened again shows it while it asks once more

@Observable
final class Stats {
    private(set) var insights: Insights?
    private(set) var records: [Record]?
    private(set) var muscles: [Int: [MuscleSets]] = [:] // by how many days
    private(set) var progress: [Int: [Best]] = [:] // by exercise
    private(set) var years: [Int: YearReview] = [:]
    private(set) var weights: [WeighIn]? // the last 90, oldest first
    private(set) var goalKg: Double?? // nil: not known yet
    private(set) var tapes: [Tape]?

    @ObservationIgnored private let session: Session

    init(_ session: Session) { self.session = session }

    // The member deleted it all
    func forgetHealthData() { (insights, weights, goalKg, tapes) = (nil, nil, nil, nil) }

    func loadInsights() async throws { insights = try await session.get("/me/insights?offset=\(TimeZone.current.secondsFromGMT() / 60)") }
    func loadRecords() async throws { records = try await session.get("/me/records") }
    func loadMuscles(_ days: Int) async throws { muscles[days] = try await session.get("/me/muscles?days=\(days)") }
    func loadProgress(_ exerciseId: Int) async throws { progress[exerciseId] = try await session.get("/exercises/\(exerciseId)/progress") }

    // From its first midnight here to its last
    func loadYear(_ year: Int) async throws {
        func start(_ year: Int) -> String { Calendar(identifier: .gregorian).date(from: DateComponents(year: year))!.formatted(.iso8601) }
        years[year] = try await session.get("/me/year?from=\(start(year))&to=\(start(year + 1))")
    }

    func loadWeights() async throws { weights = try await session.get("/me/weights") }

    func loadGoal() async throws {
        struct Goal: Decodable { var kg: Double? }
        goalKg = .some((try await session.get("/me/goal-weight") as Goal).kg)
    }

    func saveGoal(_ kg: Double?) async throws {
        struct Body: Encodable {
            let kg: Double?
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: Key.self)
                try c.encode(kg, forKey: .kg) // null, not left out, takes it off
            }
            enum Key: CodingKey { case kg }
        }
        try await session.send("PUT", "/me/goal-weight", Body(kg: kg))
        goalKg = .some(kg)
    }

    // Shown at once; back as it was if it can't be saved. `saving` nil: what's at `path` goes
    private func show<T: Encodable>(_ next: [T]?, in list: ReferenceWritableKeyPath<Stats, [T]?>, _ path: String, saving new: T?) async throws {
        let before = self[keyPath: list]
        self[keyPath: list] = next
        do {
            if let new { try await session.send("PUT", path, new) } else { try await session.delete(path) }
        } catch {
            self[keyPath: list] = before
            throw error
        }
    }

    // Today's: a second on the same day takes the first one's place
    func weighIn(_ kg: Double) async throws {
        let new = WeighIn(date: Day.today, kg: kg)
        try await show((weights ?? []).filter { $0.date != new.date } + [new], in: \.weights, "/me/weights", saving: new)
    }

    func remove(_ gone: WeighIn) async throws {
        try await show(weights?.filter { $0 != gone }, in: \.weights, "/me/weights/\(gone.date)", saving: nil)
    }

    func loadTapes() async throws { tapes = try await session.get("/me/measurements") }

    func measure(_ part: Tape.Part, _ cm: Double) async throws {
        let new = Tape(date: Day.today, part: part, cm: cm)
        try await show((tapes ?? []).filter { $0.date != new.date || $0.part != part } + [new], in: \.tapes, "/me/measurements", saving: new)
    }

    func remove(_ gone: Tape) async throws {
        try await show(tapes?.filter { $0 != gone }, in: \.tapes, "/me/measurements/\(gone.date)/\(gone.part.rawValue)", saving: nil)
    }
}
