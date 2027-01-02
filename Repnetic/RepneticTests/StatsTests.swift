import Foundation
import Testing
@testable import Repnetic

// What the website makes of the same examples, written by gym-web/src/appTraining.test.jsx and appFoods.test.jsx
private struct Cases: Decodable {
    struct Insight: Decodable {
        struct Pattern: Decodable {
            struct Row: Decodable { var weeks: Int, value: Double, label, text: String }
            var title, measure: String, rows: [Row]
        }
        struct Trend: Decodable {
            struct Point: Decodable { var i, value: Int }
            var name: String, points: [Point], change: String
        }
        var data: Insights, unit: WeightUnit, good: Int, thisWeek: String, patterns: [Pattern], trends: [Trend]
    }
    struct Weekly: Decodable {
        struct Row: Decodable, Equatable {
            var muscle: String, sets: Double, note: String
            init(_ muscle: String, _ sets: Double, _ note: String) { (self.muscle, self.sets, self.note) = (muscle, sets, note) }
            init(from decoder: Decoder) throws {
                var c = try decoder.unkeyedContainer()
                self.init(try c.decode(String.self), try c.decode(Double.self), try c.decode(String.self))
            }
        }
        var days: Int, `is`: [Row]
    }
    struct Tapes: Decodable {
        struct Row: Decodable {
            var part: Tape.Part, value: Double, change: String
            init(from decoder: Decoder) throws {
                var c = try decoder.unkeyedContainer()
                (part, value, change) = (try c.decode(Tape.Part.self), try c.decode(Double.self), try c.decode(String.self))
            }
        }
        struct Wrong: Decodable {
            var text: String, unit: Tape.Unit, error: String
            init(from decoder: Decoder) throws {
                var c = try decoder.unkeyedContainer()
                (text, unit, error) = (try c.decode(String.self), try c.decode(Tape.Unit.self), try c.decode(String.self))
            }
        }
        var list: [Tape], cm, `in`: [Row], toCm: [[Double]], wrong: [Wrong]
    }
    struct Eaten: Decodable { var recipe: String, eaten: Double, `is`: Food }

    var insights: [Insight]
    var weekly: [Weekly]
    var muscleSets: [MuscleSets]
    var tape: Tapes

    private final class Here {}
    static func read<T: Decodable>(_ file: String) -> T {
        return try! JSONDecoder().decode(T.self, from: Data(contentsOf: Bundle(for: Here.self).url(forResource: file, withExtension: "json")!))
    }
    static let all: Cases = read("training-cases")
}

@Test func patternsAndLiftsAreTheWebsites() {
    for site in Cases.all.insights {
        #expect(site.data.good == site.good)
        #expect(site.data.thisWeek == site.thisWeek)
        let mine = site.data.patterns(site.unit)
        #expect(mine.map(\.title) == site.patterns.map(\.title))
        #expect(mine.map(\.measure) == site.patterns.map(\.measure))
        for (a, b) in zip(mine.flatMap(\.rows), site.patterns.flatMap(\.rows)) {
            #expect((a.label, a.weeks, a.text) == (b.label, b.weeks, b.text))
            #expect(abs(a.value - b.value) < 1e-9)
        }
        let trends = site.data.trends(site.unit)
        #expect(trends.map(\.name) == site.trends.map(\.name))
        for (a, b) in zip(trends, site.trends) {
            #expect(a.points == b.points.map { LinePoint(i: $0.i, value: $0.value) })
            #expect(a.change(site.unit) == b.change)
        }
    }
}

@Test func setsAWeekAreTheWebsites() {
    for site in Cases.all.weekly {
        #expect(Muscle.aWeek(Cases.all.muscleSets, days: site.days).map { .init($0.muscle, $0.sets, Muscle.note($0.sets)) } == site.is)
    }
}

@Test func measurementsAreTheWebsites() {
    let site = Cases.all.tape
    for (unit, rows) in [(Tape.Unit.cm, site.cm), (.in, site.in)] {
        let mine = Tape.byPart(site.list)
        #expect(mine.map(\.part) == rows.map(\.part))
        #expect(mine.map { unit.from(cm: $0.last.cm) } == rows.map(\.value))
        #expect(mine.map { $0.last.change(from: $0.first, unit) } == rows.map(\.change))
    }
    #expect(site.toCm.allSatisfy { Tape.Unit.in.toCm($0[0]) == $0[1] })
    #expect(site.wrong.allSatisfy { ($0.unit.check($0.text).error ?? "") == $0.error })
}

@Test func servingsOfARecipeAreTheWebsites() throws {
    struct Foods: Decodable { var recipes: [Cases.Eaten] }
    let ready = try JSONDecoder().decode([Recipe].self, from: FoodLibrary.read().recipes)
    #expect(ready.count == 16)
    for site in (Cases.read("calories") as Foods).recipes {
        #expect(ready.first { $0.name == site.recipe }?.serving(site.eaten) == site.is)
    }
    let pasta = ready.first { $0.name == "Chicken pasta" }!
    #expect(["", "0", "21", "1.25"].map { pasta.check(eaten: $0).error } == ["Enter the servings eaten.", "Servings eaten must be 0.1 to 20.", "Servings eaten must be 0.1 to 20.", nil])
}

@Test func theLongestRunOfWeeks() {
    #expect(Week.longestStreak([]) == 0)
    // Sunday and the Monday after are two weeks; then one missed, then three over the new year
    #expect(Week.longestStreak(["2026-11-29", "2026-11-30", "2026-12-14", "2026-12-27", "2027-01-02", "2027-01-03"]) == 3)
}

// The website and Android send fractions of a second, which .iso8601 alone refuses on iOS 18
@Test func datesFromTheApi() throws {
    #expect(try Date.fromApi("2026-12-24T08:00:00.500Z").timeIntervalSince(Date.fromApi("2026-12-24T08:00:00Z")) == 0.5)
}

@Test func theYearShowsOnlyOnFarDates() {
    let days = { (n: Double) in Date.now.addingTimeInterval(n * 24 * 60 * 60) }
    let year = { (date: Date) in date.formatted(.dateTime.year()) }
    for (date, far) in [(days(0), false), (days(-60), false), (days(-299), false), (days(-301), true), (days(301), true)] {
        #expect(shortDay(date).contains(year(date)) == far)
        #expect(weekday(date).contains(year(date)) == far)
    }
}

@MainActor @Test func savingSaysItsBusyAndWhatWentWrong() async {
    struct Wrong: LocalizedError { var errorDescription: String? { "No signal" } }
    let saving = Saving()
    saving.run { throw Wrong() }
    #expect(saving.busy)
    while saving.busy { await Task.yield() }
    #expect(saving.message == "No signal")
    saving.run {}
    #expect(saving.message == "")
    while saving.busy { await Task.yield() }
    #expect(saving.message == "")
}
