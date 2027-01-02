import Foundation
import Testing
@testable import Repnetic

// What the website makes of the same examples, written by gym-web/src/appTraining.test.jsx
private struct Cases: Decodable {
    struct Plan: Decodable {
        struct Routine: Decodable { var name: String, exercises: [NewRoutine.Item] }
        var goal, split: String, bodyweight: Bool, `is`: [Routine]
    }
    struct Suggested: Decodable { var name: String, has: [String], day: String?, `is`: [[String]] }
    struct Warmup: Decodable {
        struct Row: Decodable { var weight: Double, reps: Int }
        var work: Double, unit: WeightUnit, `is`: [Row]
    }
    struct Plates: Decodable { var weight, bar, top, total: Double, side: [Double] }
    struct Streak: Decodable { var days: Set<String>, `is`, next: Int }
    struct WeekTotals: Decodable { var workouts, sets, durationSec: Int }
    struct Next: Decodable { var names: [String], `is`: String?, last: Date? }
    struct Sent: Decodable { var name: String, date: Date, notes: String, durationSec: Int?, exercises: [SentWorkout.Exercise] }
    struct Kept: Decodable { var body: Draft, sent: Sent }
    struct Tick: Decodable, Equatable {
        var id: Int, reps: [String]
        init(_ e: WorkExercise) { (id, reps) = (e.exerciseId, e.sets.map { $0.done ? $0.reps : "" }) }
        init(from decoder: Decoder) throws {
            var c = try decoder.unkeyedContainer()
            (id, reps) = (try c.decode(Int.self), try c.decode([String].self))
        }
    }
    struct Merged: Decodable { var mine, theirs, base: Draft, `is`: [Tick] }
    struct Decision: Decodable { var name: String, mine, base, theirs: Draft?, finished, discarded: Bool, `is`: String }
    struct Edited: Decodable { var workout: WorkoutDetail, minutes: String, sent: Sent, volume: Double }
    struct Pair<A: Decodable, B: Decodable>: Decodable {
        var a: A, b: B
        init(from decoder: Decoder) throws {
            var c = try decoder.unkeyedContainer()
            (a, b) = (try c.decode(A.self), try c.decode(B.self))
        }
    }

    var library: [LibraryExercise]
    var plans: [Plan]
    var oneSided: [Pair<String, Bool>]
    var suggestions: [Suggested]
    var warmups: [Warmup]
    var plates: [Plates]
    var durations: [Pair<Int, String>]
    var streak: Streak
    var week: WeekTotals
    var shades: [Pair<Double, Double>]
    var next: [Next]
    var draft: Kept
    var merged: Merged
    var decisions: [Decision]
    var edited: Edited
    var warmed, sided: [String]

    static let all: Cases = {
        final class Here {}
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { d in
            let text = try d.singleValueContainer().decode(String.self)
            return try Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: text.contains(".")).timeZone(separator: .omitted))
        }
        return try! decoder.decode(Cases.self, from: Data(contentsOf: Bundle(for: Here.self).url(forResource: "training-cases", withExtension: "json")!))
    }()
}

private let cases = Cases.all
private func day(_ text: String, hour: Int = 12) -> Date { Day.date(text)! + TimeInterval((hour - 12) * 3600) }

private func same(_ sent: SentWorkout, _ site: Cases.Sent) {
    #expect(sent.name == site.name)
    #expect(sent.date == site.date)
    #expect(sent.notes == site.notes)
    #expect(sent.durationSec == site.durationSec)
    #expect(sent.exercises == site.exercises)
}

@Test func plansAreTheWebsites() {
    for plan in cases.plans {
        let made = Training.plan(goal: plan.goal, split: plan.split, equipment: plan.bodyweight ? "bodyweight" : "gym", library: cases.library)
        #expect(made.map(\.name) == plan.is.map(\.name))
        for (routine, site) in zip(made, plan.is) {
            #expect(NewRoutine(name: routine.name, rows: routine.rows, unit: .kg).exercises == site.exercises)
        }
    }
}

@Test func suggestionsAreTheWebsites() {
    for s in cases.suggestions {
        let ids = s.has.compactMap { name in cases.library.first { $0.name == name }?.id }
        let (day, found) = Suggestions.find(ids, library: cases.library, name: s.name)
        #expect(day == s.day)
        #expect(found.map { [$0.exercise.name, $0.why] } == s.is, "\(s.name)")
    }
}

@Test func theBarIsLoadedAsOnTheWebsite() {
    for w in cases.warmups {
        let made = warmups(to: w.work, bar: w.unit.bars[0], w.unit)
        #expect(made.map(\.weight) == w.is.map(\.weight))
        #expect(made.map(\.reps) == w.is.map(\.reps))
    }
    for p in cases.plates {
        let side = platesEachSide(p.weight, bar: p.bar, have: WeightUnit.kg.plates.filter { $0 <= p.top })
        #expect(side == p.side)
        #expect(loaded(side, bar: p.bar) == p.total)
    }
}

@Test func theDashboardsNumbersAreTheWebsites() {
    for d in cases.durations { #expect(Week.length(d.a) == d.b) }
    #expect(Week.streak(cases.streak.days, today: day("2026-12-30")) == cases.streak.is)
    #expect(Week.streak(cases.streak.days, today: day("2027-01-13")) == cases.streak.next)
    let week = Week.totals([
        PastWorkout(id: 1, name: "", date: day("2026-12-30", hour: 8), durationSec: 3000, sets: 10),
        PastWorkout(id: 2, name: "", date: day("2026-12-24", hour: 8), sets: 5),
        PastWorkout(id: 3, name: "", date: day("2026-12-23", hour: 23), durationSec: 60, sets: 99),
    ], today: day("2026-12-30"))
    #expect(week == (cases.week.workouts, cases.week.sets, cases.week.durationSec))
    for s in cases.shades { #expect(Week.shade(s.a) == s.b) }
    #expect(Week.days(day("2026-12-30")).map(Day.of).first == "2026-12-28")
    let month = Week.month(day("2026-12-30"))
    #expect(month.count == 35 && month[0] == nil && month[1].map(Day.of) == "2026-12-01" && month[31].map(Day.of) == "2026-12-31")
}

@Test func theNextRoutineIsTheWebsites() {
    let done = [(" push ", "2026-12-28T08:00:00Z"), ("Pull", "2026-12-26T08:00:00Z"), ("Push", "2026-12-20T08:00:00Z")]
        .enumerated().map { PastWorkout(id: $0, name: $1.0, date: try! Date($1.1, strategy: .iso8601), sets: 1) }
    let item = Routine.Item(exerciseId: 1, name: "", sets: 1, supersetWithNext: false)
    for n in cases.next {
        let next = nextRoutine(n.names.enumerated().map { Routine(id: $0, name: $1, exercises: [item], fromPt: false) }, done)
        #expect(next?.routine.name == n.is)
        #expect(next?.last == n.last)
    }
}

@Test func aWorkoutFromTheWebsiteGoesOnHere() {
    same(cases.draft.body.toSend(), cases.draft.sent)
    let again = Draft(text: cases.draft.body.text)
    #expect(again?.text == cases.draft.body.text)
    #expect(again?.exercises.map(\.id) == cases.draft.body.exercises.map(\.id))
    #expect(again?.exercises[0].plates == [45, 10, 10])
    #expect(again?.exercises[2].from == 9)
    #expect(cases.draft.body.text.contains("00000000-0000-4000-8000-000000000001")) // the website compares them as text
}

@Test func twoDevicesAreSettledAsOnTheWebsite() {
    let m = cases.merged
    #expect(m.mine.merged(with: m.theirs, base: m.base).exercises.map(Cases.Tick.init) == m.is)
    for d in cases.decisions {
        #expect(Draft.decide(mine: d.mine, base: d.base, theirs: d.theirs, ended: d.finished || d.discarded).rawValue == d.is, "\(d.name)")
    }
}

@Test func aSavedWorkoutIsEditedAsOnTheWebsite() {
    let draft = Draft(editing: cases.edited.workout, unit: .lb)
    #expect(draft.minutes == cases.edited.minutes)
    same(draft.toSend(), cases.edited.sent)
    #expect(cases.edited.workout.volumeKg == cases.edited.volume)
}

@Test func warmUpsSidesAndSwaps() {
    var bench = cases.draft.body.exercises[0]
    bench.addWarmups([(45, 10)])
    #expect(bench.sets.map { $0.type?.rawValue ?? "" } == cases.warmed)
    var sided = cases.draft.body.exercises[0]
    sided.setUnilateral(true)
    #expect(sided.sets.map { $0.reps + ($0.side ?? "") } == cases.sided)
    sided.setUnilateral(false)
    #expect(sided.sets.map(\.reps) == cases.draft.body.exercises[0].sets.map(\.reps))

    for s in cases.oneSided { #expect(Training.isOneSided(s.a) == s.b) }
    let squat = cases.library.first { $0.name == "Barbell Squat" }!, press = cases.library.first { $0.name == "Leg Press" }!
    let old = WorkExercise(exerciseId: squat.id, name: squat.name, withNext: true, sets: [WorkSet(type: .warmup), WorkSet(), WorkSet()])
    var new = old.swapped(for: press)
    #expect(new.sets.count == 2 && new.withNext && new.from == squat.id)
    #expect(Training.standIns(for: new, in: cases.library).first?.id == squat.id) // the way back
    #expect(!Training.standIns(for: old, in: cases.library).isEmpty)
    new.fillIn(Bests(previous: [LastSet(type: .warmup), LastSet(weightKg: 80, reps: 8, side: "L"), LastSet(weightKg: 80, reps: 8, side: "R")]), rows: 2)
    #expect(new.sets.map(\.side) == ["L", "R", "L", "R"])
    #expect(new.previous(0)?.weightKg == 80)
}

@Test func aPastWorkoutsNameFollowsItsDate() {
    var past = Draft.newPast(.kg, now: day("2026-12-30"))
    past.bodyKg = 80
    past.happened(at: day("2026-12-24"), now: day("2026-12-30"))
    #expect(past.name == Draft.name(for: day("2026-12-24")))
    #expect(past.bodyKg == nil)
    past.name = "Legs"
    past.happened(at: day("2027-12-24"), now: day("2026-12-30"))
    #expect(past.name == "Legs" && past.startedAt == day("2026-12-30"))
}

@Test func aRoutineInAList() {
    let routine = { (names: [String]) in
        Routine(id: 1, name: "Leg day", exercises: names.map { Routine.Item(exerciseId: 1, name: $0, sets: 3, supersetWithNext: false) }, fromPt: false).summary
    }
    #expect(routine([]) == "Its exercises were deleted.")
    #expect(routine(["Squat"]) == "Squat")
    #expect(routine(["Squat", "Lunge", "Leg Press"]) == "Squat and\u{A0}2\u{A0}more")
}
