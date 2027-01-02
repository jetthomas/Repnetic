import Foundation
import Testing
@testable import Repnetic

private let start = Date(timeIntervalSince1970: 1_800_000_000)

private func exercise(_ sets: [WorkSet], equipment: String = "barbell", withNext: Bool = false, bests: Bests = Bests(), id: Int = 1) -> WorkExercise {
    WorkExercise(exerciseId: id, name: "E\(id)", equipment: equipment, withNext: withNext, bests: bests, sets: sets)
}

private func draft(_ exercises: [WorkExercise], unit: WeightUnit = .kg, bodyKg: Double? = nil) -> Draft {
    Draft(name: " Push ", startedAt: start, unit: unit, bodyKg: bodyKg, exercises: exercises)
}

private func done(_ weight: String, _ reps: String, side: String? = nil, type: SetType? = nil, after: TimeInterval = 60) -> WorkSet {
    WorkSet(weight: weight, reps: reps, done: true, doneAt: start + after, side: side, type: type)
}

@Test func onlyTickedSetsAreSent() throws {
    let workout = draft([
        exercise([done("80", "8"), WorkSet(weight: "80", reps: "8")], withNext: true),
        exercise([WorkSet()], withNext: true, id: 2), // nothing ticked, so it goes and the superset closes over it
        exercise([done("10", "12", after: 300)], equipment: "dumbbell", id: 3),
        exercise([done("0", "9")], equipment: "body only", id: 4),
    ], bodyKg: 78)
    let sent = workout.toSend()
    #expect(sent.name == "Push")
    #expect(sent.durationSec == 300)
    #expect(sent.exercises.map(\.exerciseId) == [1, 3, 4])
    #expect(sent.exercises.map(\.supersetWithNext) == [true, false, false])
    #expect(sent.exercises[0].sets == [.init(weightKg: 80, reps: 8)])
    #expect(sent.exercises[2].sets[0].bodyWeightKg == 78)
    #expect(workout.unticked == 1)
}

@Test func poundsSurviveTheRoundTrip() {
    #expect(WeightUnit.lb.from(kg: 80) == 176.4)
    #expect(WorkSet(weight: "176.4", kg: 80).exactKg(.lb) == 80) // not 80.014
    #expect(WorkSet(weight: "135").exactKg(.lb) == 61.235)
    #expect(WorkSet(weight: "180", kg: 80).exactKg(.lb) == 81.647)
}

@Test func blankBoxesTakeTheTargetThenLastTime() {
    let last = Bests(previous: [.init(weightKg: 40, reps: 8, type: .warmup), .init(weightKg: 77.5, reps: 7)])
    var e = exercise([WorkSet(type: .warmup), WorkSet()], bests: last)
    #expect(e.filled(1, .kg).weight == "77.5")
    e.targetKg = 80
    #expect(e.filled(0, .kg).weight == "40") // a warm-up has no target
    #expect(e.filled(1, .kg).weight == "80")
    #expect(e.filled(1, .kg).reps == "7")
    e.bests.next = NextLift(topKg: 80, up: true)
    #expect(e.filled(1, .kg).weight == "82.5")
    #expect(!exercise([WorkSet()]).filled(0, .kg).isValid(.kg))
    #expect(exercise([WorkSet(reps: "5")], equipment: "body only").filled(0, .kg).isValid(.kg))
}

@Test func whatCanBeTicked() {
    #expect(WorkSet(weight: "1000", reps: "1000").isValid(.kg))
    #expect(!WorkSet(weight: "1000.5", reps: "5").isValid(.kg))
    #expect(WorkSet(weight: "2204.6", reps: "5").isValid(.lb))
    #expect(!WorkSet(weight: "80", reps: "0").isValid(.kg))
    #expect(cleanWeight("82,5") == "82.5")
    #expect(cleanWeight(".5") == nil)
    #expect(cleanWeight("8a") == nil)
}

@Test func recordsBeatTheBestAndThisWorkout() {
    let best = Bests(e1rmKg: 100, bodyweightReps: 10)
    #expect(draft([exercise([done("80", "8")], bests: best)]).isPR(0, 0)) // 101.3
    #expect(!draft([exercise([done("80", "7")], bests: best)]).isPR(0, 0)) // 98.7
    #expect(!draft([exercise([done("85", "8"), WorkSet(weight: "80", reps: "8")], bests: best)]).isPR(0, 1))
    #expect(!draft([exercise([done("90", "8", type: .warmup)], bests: best)]).isPR(0, 0))
    #expect(!draft([exercise([done("80", "8")])]).isPR(0, 0)) // a first time
    #expect(draft([exercise([done("0", "11")], equipment: "body only", bests: best)]).isPR(0, 0))
}

@Test func aSharedWorkoutsSetsAndMuscles() {
    func set(_ kg: Double, body: Double? = nil, type: SetType? = nil) -> SentWorkout.Logged { .init(weightKg: kg, reps: 8, type: type, bodyWeightKg: body) }
    #expect(set(80).short(.kg) == "80 kg × 8")
    #expect(set(10, body: 78).short(.kg) == "BW + 10 kg × 8")
    #expect(set(0, body: 78).short(.kg) == "BW × 8")
    func did(_ id: Int, _ sets: [SentWorkout.Logged]) -> WorkoutDetail.Exercise { .init(exerciseId: id, name: "", supersetWithNext: false, sets: sets) }
    let workout = WorkoutDetail(id: 1, name: "", date: .now, sets: 2, exercises: [did(1, [set(80)]), did(2, [set(20)]), did(3, [set(40, type: .warmup)])])
    func known(_ id: Int, _ main: String, _ also: String) -> LibraryExercise { .init(id: id, name: "", primaryMuscles: [main], secondaryMuscles: [also]) }
    let library = [known(1, "chest", "triceps"), known(2, "triceps", "chest"), known(3, "calves", "abs")]
    #expect(workout.shades(library) == ["chest": 1, "triceps": 1]) // never dimmed again, and none from a warm-up
    #expect(workout.shades([]).isEmpty)
}

@Test func aTickMovesRoundTheSuperset() {
    var workout = draft([
        exercise([done("1", "1"), WorkSet()], withNext: true), exercise([WorkSet(), WorkSet()], id: 2), exercise([WorkSet()], id: 3),
    ])
    #expect(workout.openAfter(0, 0) == 1)
    workout.exercises[1].sets[0].done = true
    #expect(workout.openAfter(1, 0) == 0)
    #expect(workout.openAfter(2, 0) == 2)
}

@Test func movingKeepsSupersetsTogether() {
    let list = [exercise([WorkSet()], withNext: true), exercise([WorkSet()], id: 2), exercise([WorkSet()], id: 3)]
    var workout = draft(list)
    workout.exercises.move(2, by: -1)
    #expect(workout.exercises.map(\.exerciseId) == [3, 1, 2])
    #expect(workout.exercises.map(\.withNext) == [false, true, false])
    workout.exercises.move(2, by: -1)
    #expect(workout.exercises.map(\.exerciseId) == [3, 2, 1])
    #expect(workout.exercises.map(\.withNext) == [false, true, false])
    workout.exercises.take(out: 2)
    #expect(workout.exercises.map(\.withNext) == [false, false])
}

@Test func draggedOnesLandInTheNearestGap() {
    #expect(landing(-0.3, among: [1, 2, 1]) == (0, 0))
    #expect(landing(0.6, among: [1, 2, 1]) == (1, 1))
    #expect(landing(1.9, among: [1, 2, 1]) == (1, 1)) // nearer the gap before the superset than the one after it
    #expect(landing(2.2, among: [1, 2, 1]) == (2, 3))
    #expect(landing(9, among: [1, 2, 1]) == (3, 4))
    var list = [exercise([WorkSet()]), exercise([WorkSet()], withNext: true, id: 2), exercise([WorkSet()], id: 3), exercise([WorkSet()], id: 4)]
    #expect(list.groups == [0..<1, 1..<3, 3..<4])
    list.land(list[2].id, at: 0) // a superset goes as one
    #expect(list.map(\.exerciseId) == [2, 3, 1, 4])
    list.land(list[2].id, at: 2)
    #expect(list.map(\.exerciseId) == [2, 3, 4, 1])
    #expect(list.map(\.withNext) == [true, false, false, false])
}

@Test func setsAreNumberedAndPutBack() {
    var e = exercise([WorkSet(type: .warmup), WorkSet(side: "L"), WorkSet(side: "R"), WorkSet(side: "L")],
                     bests: Bests(previous: [.init(weightKg: 1, reps: 1), .init(weightKg: 2, reps: 2)]))
    e.unilateral = true
    #expect(e.sets.indices.map(e.label) == ["W", "1L", "1R", "2L"])
    let before = e
    let (set, last) = e.removeSet(0)
    #expect(e.previous(0)?.weightKg == 2)
    e.putBack(set, last, at: 0)
    #expect(e == before)
    e.addSet()
    #expect(e.sets.suffix(2).map(\.side) == ["L", "R"])
}

@Test func platesOnTheBar() {
    func side(_ weight: Double, _ unit: WeightUnit) -> [Double] { platesEachSide(weight, bar: unit.bars[0], have: unit.plates) }
    #expect(side(80, .kg) == [25, 5])
    #expect(side(100, .kg) == [25, 15])
    #expect(side(20, .kg) == [])
    #expect(side(135, .lb) == [45])
}

@Test func datesOfBirth() {
    let today = Calendar(identifier: .gregorian).date(from: DateComponents(year: 2026, month: 12, day: 29))!
    func check(_ d: String, _ m: String, _ y: String) -> String? { try? BirthDate.check(day: d, month: m, year: y, today: today).get() }
    #expect(check("7", "5", "1990") == "1990-05-07")
    #expect(check("29", "12", "2010") == "2010-12-29") // 16 today
    #expect(check("30", "12", "2010") == nil)
    #expect(check("31", "02", "1990") == nil)
    #expect(check("17", "05", "90") == nil)
    #expect(check("", "05", "1990") == nil)
}

@Test func theNewerPolicyIsntAskedForAgain() {
    #expect(Policy.isDue(nil))
    #expect(Policy.isDue("2020-01-01"))
    #expect(!Policy.isDue(Policy.current.version))
    #expect(!Policy.isDue("2099-01-01"))
}

@Test func aDraftIsKeptAsItWas() throws {
    let before = draft([exercise([done("80", "8"), WorkSet(type: .drop)], bests: Bests(e1rmKg: 90))])
    #expect(try #require(Draft(text: before.text)).text == before.text)
}

@Test func aFinishedWorkoutStaysFinished() {
    let workouts = Workouts(Session())
    workouts.start()
    #expect(workouts.draft != nil)
    workouts.discard()
    workouts.change { $0.name = "typed as the screen closed" }
    #expect(workouts.draft == nil)
}
