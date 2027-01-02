import Foundation
import Testing
@testable import Repnetic

// What the website makes of the same files, written by gym-web/src/appImport.test.jsx
private struct Cases: Decodable {
    struct File: Decodable {
        struct Is: Decodable { var error: String?, unit: WeightUnit?, skipped: Int?, log: CsvFile.Log?, workouts: [Workout]? }
        var name, text: String, `is`: Is
    }
    struct Workout: Decodable {
        var key: String?, name: String, start: Date, durationSec: Double?, notes: String, exercises: [CsvFile.Exercise]
        var it: CsvFile.Workout { .init(key: key ?? "", name: name, start: start, durationSec: durationSec, notes: notes, exercises: exercises) }
    }
    struct Body: Decodable {
        struct Is: Decodable, Equatable { var name: String, date: Date, notes: String, durationSec: Int?, exercises: [SentWorkout.Exercise] }
        var workout: Workout, unit: WeightUnit, `is`: Is?
    }
    struct Item: Decodable { var id: Int, name: String, equipment: String? }
    struct Id: Decodable { var start: Double, name, `is`: String }
    struct Log: Decodable {
        struct Is: Decodable { var food: [NewLog.FoodsOf], bodyWeights: [WeighIn], water: [DayWater], measurements: [Tape], there, old: Int }
        var all: CsvFile.Log, `is`: Is
    }
    var today: String, files: [File], library: [Item], matched: [[String?]], ids: [String: Int], bodies: [Body], importId: Id
    var account: WholeLog, exported: String, fresh: [Int], log: Log

    static let all: Cases = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { CsvFile.date(try $0.singleValueContainer().decode(String.self).replacing(/\.\d+Z$/, with: "Z"))! }
        return try! decoder.decode(Cases.self, from: Data(contentsOf: Bundle(for: Here.self).url(forResource: "import-cases", withExtension: "json")!))
    }()
}
private final class Here {}
private let cases = Cases.all

@Test func filesReadAsOnTheWebsite() throws {
    for file in cases.files {
        do {
            let found = try CsvFile(file.text)
            #expect(found.unit == file.is.unit, "\(file.name)")
            #expect(found.skipped == file.is.skipped, "\(file.name)")
            #expect(found.log == file.is.log, "\(file.name)")
            let want: [CsvFile.Workout] = (file.is.workouts ?? []).map(\.it)
            #expect(found.workouts == want, "\(file.name)")
        } catch {
            #expect(error.localizedDescription == file.is.error, "\(file.name)")
        }
    }
    #expect(CsvFile.example == cases.files.first { $0.name == "example" }?.text)
}

@Test func namesMatchTheLibrary() {
    let library = cases.library.map { LibraryExercise(id: $0.id, name: $0.name, equipment: $0.equipment, primaryMuscles: [], secondaryMuscles: []) }
    let found = matchExercises(cases.matched.map { $0[0]! }, library)
    for pair in cases.matched { #expect(found[pair[0]!]?.name == pair[1], "\(pair[0]!)") }
}

@Test func importedWorkoutsKeepToTheApisLimits() {
    for body in cases.bodies {
        let sent = body.workout.it.toSend(body.unit, cases.ids)
        let got: Cases.Body.Is? = sent.map { .init(name: $0.name, date: $0.date, notes: $0.notes, durationSec: $0.durationSec, exercises: $0.exercises) }
        #expect(got == body.is)
    }
    let id = cases.importId
    #expect(CsvFile.Workout(name: id.name, start: Date(timeIntervalSince1970: id.start / 1000), notes: "", exercises: []).importId == id.is)
}

@Test func onlyWhatIsMissingIsImported() throws {
    let own = try CsvFile(cases.exported)
    #expect(own.newWorkouts(beside: cases.account).count == cases.fresh[0])
    var other = own
    other.workouts = own.workouts.map { w in with(w) { $0.key += "!" } }
    #expect(other.newWorkouts(beside: cases.account).count == cases.fresh[1])
    let new = NewLog(cases.log.all, beside: cases.account, today: cases.today), want = cases.log.is
    #expect(new.food == want.food && new.bodyWeights == want.bodyWeights && new.water == want.water && new.measurements == want.measurements)
    #expect(new.there == want.there && new.old == want.old)
}

// Int(_:) closes the app on a number past 64 bits
@Test func aNumberTooBigDoesntCloseTheApp() throws {
    let sets = "Workouts\nDate,Start time,Workout,Exercise,Set,Reps,RIR\n2026-05-11,18:30,Push,Bench Press,1,8,1e30"
    #expect(try CsvFile(sets).workouts[0].exercises[0].sets[0].rir == nil)
    for rows in ["Water\nDate,Water (ml)\n2026-05-11,1e30", "Calories\nDate,Meal,Food,kcal,Protein (g),Carbs (g),Fat (g)\n2026-05-11,Lunch,Egg,1e30,6,0,5"] {
        #expect(throws: ApiError.self) { try CsvFile("\(sets)\n\(rows)") }
    }
    let long = CsvFile.Workout(name: "Push", start: .now, durationSec: 1e30, notes: "", exercises: [.init(name: "Bench", superset: "", notes: nil, sets: [.init(weight: 80, reps: 8)])])
    #expect(long.toSend(.kg, ["Bench": 1])?.durationSec == 86400)
}

@Test func theExportIsTheWebsites() { #expect(cases.account.csv == cases.exported) }

@Test func yearsOfTrainingReadQuickly() throws {
    let rows = (0..<20_000).map { "2026-05-\(10 + $0 / 1000) 18:30,Day \($0 / 20),1h 5m,Bench Press,1,80,8,8,ok" }
    let started = Date()
    #expect(try CsvFile((["Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,RPE,Workout Notes"] + rows).joined(separator: "\n")).names[0].sets == 20_000)
    #expect(Date().timeIntervalSince(started) < 10)
}
