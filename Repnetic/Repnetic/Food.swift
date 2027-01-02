import Foundation

// Food and its working-out: the website's rules (gym-web/src: meals.js, commonFoods.js, swaps.js and
// FoodSheet.jsx), checked against it by CaloriesTests.swift

enum Meal: String, Codable, CaseIterable {
    case breakfast, lunch, dinner, snacks

    var name: String {
        switch self {
        case .breakfast: String(localized: "Breakfast")
        case .lunch: String(localized: "Lunch")
        case .dinner: String(localized: "Dinner")
        case .snacks: String(localized: "Snacks")
        }
    }

    // The one it's most likely time for
    static func now(_ hour: Int = Calendar.current.component(.hour, from: .now)) -> Meal {
        hour < 11 ? .breakfast : hour < 16 ? .lunch : hour < 21 ? .dinner : .snacks
    }
}

struct Food: Codable, Equatable {
    var name: String
    var kcal: Double
    var proteinG: Double
    var carbsG: Double
    var fatG: Double

    // The API takes whole calories, and refuses 450.0
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(Int(kcal.rounded()), forKey: .kcal)
        try c.encode(proteinG, forKey: .proteinG)
        try c.encode(carbsG, forKey: .carbsG)
        try c.encode(fatG, forKey: .fatG)
    }

    // This food per 100 g, as `grams` of it: "Oats (100 g)" -> "Oats (40 g)". `typed`: the name in the box,
    // which keeps anything the member typed
    func forGrams(_ grams: Int, name typed: String? = nil) -> Food {
        func part(_ n: Double) -> Double { (n * Double(grams) / 100).rounded() }
        return Food(
            name: "\((typed ?? name).withoutGrams) (\(grams) g)", kcal: part(kcal), proteinG: part(proteinG), carbsG: part(carbsG), fatG: part(fatG))
    }

    // `n` servings as one entry with the totals
    func servings(_ n: Int) -> Food {
        guard n > 1 else { return self }
        func grams(_ g: Double) -> Double { (g * Double(n) * 100).rounded() / 100 }
        return Food(
            name: name.times(n), kcal: (kcal * Double(n)).rounded(), proteinG: grams(proteinG), carbsG: grams(carbsG), fatG: grams(fatG))
    }

    // Low in protein and high in fat, in an entry big enough to matter
    var isWorthSwapping: Bool { kcal >= 100 && 4 * proteinG / kcal < 0.3 && 9 * fatG / kcal > 0.5 }
}

extension String {
    var withoutGrams: String { replacing(/\ \([0-9]+ g\)$/, with: "") }

    // "Banana" -> "Banana × 2", and "Banana × 2" -> "Banana × 4", cut to the API's 100 characters
    func times(_ n: Int) -> String {
        guard n > 1 else { return self }
        let had = wholeMatch(of: /(.*) × ([0-9]+)/)
        let suffix = " × \((had.flatMap { Int($0.2) } ?? 1) * n)"
        return (had.map { String($0.1) } ?? self).prefix(100 - suffix.count) + suffix
    }
}

extension Collection<Food> {
    func total(_ part: KeyPath<Food, Double>) -> Double { reduce(0) { $0 + $1[keyPath: part] } }

    // "Oats, Banana, Milk": as many of the names as fit in the API's 100 characters
    var mealName: String {
        dropFirst().reduce(into: (name: first?.name ?? "", full: false)) { so, food in
            let next = "\(so.name), \(food.name)"
            if next.count > 100 { so.full = true } else if !so.full { so.name = next }
        }.name
    }
}

// Whole calories with the phone's own thousands mark; grams to one place
func whole(_ n: Double) -> String { Int(n.rounded()).formatted() }
func grams(_ n: Double) -> String { ((n * 10).rounded() / 10).formatted(.number.precision(.fractionLength(0...1))) }

// The foods to pick from, copied from the website by gym-web/src/appFoods.test.jsx: about 100 popular ones, each
// with a usual portion, and 11,000 more. All per 100 g
nonisolated struct FoodLibrary: Sendable {
    struct Item: Sendable, Equatable {
        let name: String
        let numbers: [Double] // kcal, protein, carbs, fat
        let grams: Int
        let lower: String
        let words: [[UInt8]]
    }

    private let popular: [Item]
    private let library: [Item]
    private let usNames: [String: String] // the US name for foods the library only has under that one
    let swaps: Data // JSON, for Swaps below
    let ideas: Data
    let recipes: Data // the ready-made ones

    // Read once, off the main thread: it's 700 KB
    static let shared = Task.detached(priority: .userInitiated) { read() }

    static func read() -> FoodLibrary {
        let file = Bundle.main.url(forResource: "foods", withExtension: "json")!
        let all = try! JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: Any]
        func items(_ key: String) -> [Item] {
            (all[key] as! [[Any]]).map { row in
                let english = row[0] as! String, name = key == "popular" ? named(english) : english, n = row.dropFirst().map { ($0 as! NSNumber).doubleValue }
                let lower = name.lowercased()
                return Item(name: name, numbers: Array(n.prefix(4)), grams: n.count > 4 ? Int(n[4]) : 100, lower: lower, words: words(name == english ? lower : "\(lower) \(english.lowercased())").map { Array($0.utf8) })
            }
        }
        return FoodLibrary(
            popular: items("popular"), library: items("library"), usNames: all["usNames"] as! [String: String],
            swaps: try! JSONSerialization.data(withJSONObject: all["swaps"]!), ideas: try! JSONSerialization.data(withJSONObject: all["ideas"]!),
            recipes: try! JSONSerialization.data(withJSONObject: all["recipes"]!))
    }

    private static func words(_ text: String) -> [String] { text.split { !$0.isLetter && !$0.isNumber && $0 != "%" }.map(String.init) }

    // The first 5 for what's typed, and how many there are. A food matches when each typed word starts one of
    // its words, in any order. The name itself comes first, then popular foods, then the rest, plainest first
    func search(_ text: String) -> (foods: [Item], total: Int) {
        let typed = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        func one(_ word: String) -> String { word.count > 2 && word.hasSuffix("s") ? String(word.dropLast()) : word }
        let wanted = typed.count < 2 ? [] : Self.words(typed).map { word in
            ([one(word)] + (word.count > 3 ? usNames.filter { $0.key.hasPrefix(one(word)) }.map(\.value) : [])).map { Array($0.utf8) }
        }
        guard !wanted.isEmpty else { return ([], 0) }
        let start = one(typed)
        func rank(_ item: Item) -> Int { item.lower == typed || item.lower == start ? 0 : item.lower.hasPrefix(start) ? 1 : 2 }
        func found(_ list: [Item]) -> [(Int, Item)] {
            let hits = list.filter { item in wanted.allSatisfy { ways in item.words.contains { w in ways.contains { w.starts(with: $0) } } } }
                .map { (rank($0), $0) }
            return (0...2).flatMap { r in hits.filter { $0.0 == r } }
        }
        let all = found(popular) + found(library)
        return ((all.filter { $0.0 == 0 } + all.filter { $0.0 != 0 }).prefix(5).map(\.1), all.count)
    }
}

extension FoodLibrary.Item {
    var food: Food { Food(name: name, kcal: numbers[0], proteinG: numbers[1], carbsG: numbers[2], fatG: numbers[3]) }
}

// Better foods for some of what was logged, and high-protein meals to log in one tap
struct Swaps {
    struct Idea: Decodable { var name: String, meal: Meal, foods: [Food] }
    private struct Rule: Decodable { var pattern: String, food: Food }

    let ideas: [Idea]
    private let rules: [Rule]

    init(_ library: FoodLibrary) {
        ideas = try! JSONDecoder().decode([Idea].self, from: library.ideas).map { Idea(name: named($0.name), meal: $0.meal, foods: $0.foods.map(\.translated)) }
        rules = try! JSONDecoder().decode([Rule].self, from: library.swaps)
    }

    // The first rule that fits its name wins, so "cream cheese" is a cheese
    func instead(of food: Food) -> Food? {
        guard food.isWorthSwapping else { return nil }
        return rules.first { food.name.range(of: $0.pattern, options: [.regularExpression, .caseInsensitive]) != nil }?.food.translated
    }
}

// The food form as typed (FoodSheet.swift): its boxes hold the totals for all the servings
struct FoodForm: Equatable {
    enum Box: CaseIterable { case kcal, protein, carbs, fat }

    static let mostServings = 20

    var name = ""
    private(set) var boxes: [Box: String] = [:]
    private(set) var servings = 1
    private(set) var per100: Food? // picked or scanned, so its grams can be changed
    private(set) var grams = ""
    private var kcalTyped = false
    // One serving of what the boxes show, unrounded, so stepping Servings up and down never drifts
    private var one: [Box: Double] = [:]

    init(_ food: Food? = nil) {
        guard let food else { return }
        name = food.name
        boxes = [.kcal: plain(food.kcal), .protein: plain(food.proteinG), .carbs: plain(food.carbsG), .fat: plain(food.fatG)]
        kcalTyped = true
    }

    func number(_ box: Box) -> Double { Double(boxes[box] ?? "") ?? 0 }

    private mutating func put(_ box: Box, _ text: String) {
        one[box] = Double(text).map { $0 / Double(servings) }
        boxes[box] = text
    }

    mutating func type(_ text: String, in box: Box) {
        put(box, text)
        if box == .kcal {
            kcalTyped = !text.isEmpty
        } else if !kcalTyped {
            let kcal = Targets.kcal(protein: number(.protein), carbs: number(.carbs), fat: number(.fat))
            put(.kcal, kcal == 0 ? "" : plain(kcal.rounded()))
        }
    }

    // Boxes left blank stay blank
    private mutating func show() {
        for (box, value) in one {
            let n = value * Double(servings)
            boxes[box] = plain(box == .kcal ? n.rounded() : (n * 100).rounded() / 100)
        }
    }

    mutating func step(to n: Int) {
        servings = n
        show()
    }

    // That many grams is one serving
    private mutating func fill(_ food: Food, _ grams: Int, name typed: String?) {
        let f = food.forGrams(grams, name: typed)
        name = f.name
        one = [.kcal: f.kcal, .protein: f.proteinG, .carbs: f.carbsG, .fat: f.fatG]
        show()
    }

    mutating func pick(_ food: Food, grams: Int) {
        per100 = food
        self.grams = String(grams)
        fill(food, grams, name: nil)
    }

    mutating func type(grams text: String) {
        grams = text
        if let per100, let g = Int(text), g > 0 { fill(per100, g, name: name) }
    }

    // As logged, and one serving of it for My foods
    var food: Food { Food(name: trimmed.times(servings), kcal: number(.kcal), proteinG: number(.protein), carbsG: number(.carbs), fatG: number(.fat)) }
    var single: Food {
        guard servings > 1 else { return food }
        func g(_ box: Box) -> Double { ((one[box] ?? 0) * 100).rounded() / 100 }
        return Food(name: trimmed, kcal: (one[.kcal] ?? 0).rounded(), proteinG: g(.protein), carbsG: g(.carbs), fatG: g(.fat))
    }
    private var trimmed: String { String(name.trimmingCharacters(in: .whitespaces).prefix(100)) }

    var nameError: String? { trimmed.isEmpty ? String(localized: "Enter a name for the food.") : nil }
    func check(_ box: Box) -> Check {
        let text = boxes[box] ?? ""
        guard box == .kcal else { return Check(text, 0...2000, String(localized: "Must be 2,000 g or less.")) }
        return text.isEmpty ? Check(error: String(localized: "Enter the calories.")) : Check(text, 0...10_000, String(localized: "Calories must be 0 to 10,000."))
    }
    var isRight: Bool { nameError == nil && Box.allCases.allSatisfy { check($0).error == nil } }
}

// What's wrong with a box, and whether more typing could still fix it, so it's worth a pause before saying so
struct Check: Equatable {
    var error: String?
    var wait = true

    init(error: String?, wait: Bool = true) { (self.error, self.wait) = (error, wait) }

    // A number box: right when it's blank or in the range
    init(_ text: String, _ range: ClosedRange<Double>, _ message: String) {
        let n = Double(text) ?? 0
        guard !text.isEmpty, !range.contains(n) else { return }
        (error, wait) = (message, n < range.lowerBound)
    }
}
