import Foundation
import Testing
@testable import Repnetic

// What the website makes of the same examples, written by gym-web/src/appFoods.test.jsx
private struct Cases: Decodable {
    struct Target: Decodable {
        struct Numbers: Decodable {
            struct Raised: Decodable { var from: Int, min: Int?, under18: Bool? }
            var kcal, proteinG, carbsG, fatG: Int
            var raised: Raised?
        }
        var profile: Profile, target: Numbers?
    }
    struct Search: Decodable { var text: String, foods: [String], total: Int }
    struct Grams: Decodable { var food: Food, grams: Int, name: String?, `is`: Food }
    struct Servings: Decodable { var food: Food, n: Int, `is`: Food }
    struct Names: Decodable { var names: [String], `is`: String }
    struct Swapped: Decodable { var logged: [Food], low: [Bool], to: [[String]] }

    var today: String
    var targets: [Target]
    var searches: [Search]
    var grams: [Grams]
    var servings: [Servings]
    var mealNames: [Names]
    var swaps: Swapped

    static let all: Cases = {
        final class Here {}
        let file = Bundle(for: Here.self).url(forResource: "calories", withExtension: "json")!
        return try! JSONDecoder().decode(Cases.self, from: Data(contentsOf: file))
    }()
}

@Test func targetsAreTheWebsites() {
    for (profile, numbers) in Cases.all.targets.map({ ($0.profile, $0.target) }) {
        var expected = numbers.map { Targets(kcal: $0.kcal, proteinG: $0.proteinG, carbsG: $0.carbsG, fatG: $0.fatG) }
        if let raised = numbers?.raised { expected?.raised = raised.min.map { .toLeast(from: raised.from, least: $0) } ?? .under18 }
        #expect(Targets(profile, today: Cases.all.today) == expected)
    }
}

@Test func searchFindsWhatTheWebsiteFinds() {
    let library = FoodLibrary.read()
    for search in Cases.all.searches {
        let found = library.search(search.text)
        #expect(found.foods.map(\.name) == search.foods, "\(search.text)")
        #expect(found.total == search.total, "\(search.text)")
    }
}

@Test func portionsAreTheWebsites() {
    for c in Cases.all.grams { #expect(c.food.forGrams(c.grams, name: c.name) == c.is) }
    for c in Cases.all.servings { #expect(c.food.servings(c.n) == c.is) }
    for c in Cases.all.mealNames { #expect(c.names.map { Food(name: $0, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0) }.mealName == c.is) }
}

@Test func swapsAreTheWebsites() {
    let swaps = Swaps(FoodLibrary.read()), foods = Cases.all.swaps.logged
    #expect(foods.map(\.isWorthSwapping) == Cases.all.swaps.low)
    #expect(foods.compactMap { food in swaps.instead(of: food).map { [food.name, $0.name] } } == Cases.all.swaps.to)
    #expect(swaps.ideas.count == 4)
}

@Test func theFormKeepsOneServingExact() {
    var form = FoodForm()
    form.name = "Curry"
    #expect(!form.isRight) // no calories
    form.type("10", in: .protein)
    form.type("20", in: .carbs)
    form.type("5", in: .fat)
    #expect(form.boxes[.kcal] == "165") // 4 a gram of protein and carbs, 9 of fat
    form.step(to: 3)
    #expect(form.boxes[.kcal] == "495" && form.boxes[.protein] == "30")
    form.type("500", in: .kcal) // for all three
    #expect(form.food == Food(name: "Curry × 3", kcal: 500, proteinG: 30, carbsG: 60, fatG: 15))
    #expect(form.single == Food(name: "Curry", kcal: 167, proteinG: 10, carbsG: 20, fatG: 5))
    form.type("40", in: .protein)
    #expect(form.boxes[.kcal] == "500") // typed, so the macros leave it alone
    form.step(to: 1)
    form.step(to: 3)
    #expect(form.boxes[.kcal] == "500")
    form.type("10001", in: .kcal)
    #expect(form.check(.kcal) == Check(error: "Calories must be 0 to 10,000.", wait: false))
}

@Test func pickedFoodsFollowTheirGrams() {
    var form = FoodForm()
    form.pick(Food(name: "Oats", kcal: 379, proteinG: 13.2, carbsG: 67.7, fatG: 6.5), grams: 40)
    #expect(form.food == Food(name: "Oats (40 g)", kcal: 152, proteinG: 5, carbsG: 27, fatG: 3))
    form.name = "My oats (40 g)"
    form.type(grams: "80")
    #expect(form.name == "My oats (80 g)" && form.boxes[.kcal] == "303")
    form.type(grams: "")
    #expect(form.boxes[.kcal] == "303")
}

@Test func daysAreThePhonesOwn() {
    #expect(Day.add(-1, to: "2026-03-01") == "2026-02-28")
    #expect(Day.add(1, to: "2026-12-31") == "2027-01-01")
    #expect(Day.years(from: "2010-12-31", to: "2026-12-30") == 15)
}

@Test func daysFollowThePhoneToAnotherTimeZone() {
    let home = NSTimeZone.default
    defer { NSTimeZone.default = home }
    let landed = Date(timeIntervalSince1970: 1_798_920_000) // 20:00 on 2 January 2027 in London
    NSTimeZone.default = TimeZone(identifier: "Australia/Sydney")!
    #expect(Day.of(landed) == "2027-01-03")
    NSTimeZone.default = TimeZone(identifier: "Europe/London")!
    #expect(Day.of(landed) == "2027-01-02")
}

@Test func foodGoesToTheApiAsItTakesIt() throws {
    let body = WaitingFoods.Body(date: "2026-12-30", meal: .snacks, foods: [Food(name: "Egg", kcal: 72, proteinG: 6.3, carbsG: 0, fatG: 5)], clientId: "a")
    let sent = String(decoding: try Api.json(body), as: UTF8.self)
    #expect(sent.contains(#""kcal":72,"#) || sent.contains(#""kcal":72}"#)) // the API refuses 72.0
    let entry = #"{"id":3,"meal":"lunch","name":"Egg","kcal":72,"proteinG":6.3,"carbsG":0.0,"fatG":5.0}"#
    let read: FoodEntry = try Api.read(Data(entry.utf8))
    #expect(try JSONDecoder().decode(FoodEntry.self, from: JSONEncoder().encode(read)) == read)
    #expect(read.food == body.foods[0])
}

@Test func foodWithNoSignalWaits() throws {
    let session = Session() // logged out, so nothing can go
    let calories = Calories(session)
    let food = Food(name: "Egg", kcal: 72, proteinG: 6, carbsG: 0, fatG: 5)
    try calories.log([food, food], to: .lunch, on: "2026-12-30")
    #expect(calories.foods(on: "2026-12-30").map(\.food) == [food, food])
    #expect(calories.foods(on: "2026-12-29").isEmpty)
    #expect(Calories(session).foods(on: "2026-12-30").count == 2) // through a restart
    Kept.remove("foods-")
}
