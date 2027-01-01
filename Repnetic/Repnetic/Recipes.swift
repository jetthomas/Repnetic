import Foundation

// One of the member's own (it has an id), or a ready-made one (it has a meal), which only a copy of can be changed
struct Recipe: Codable, Equatable {
    var id: Int?
    var name: String
    var meal: Meal?
    var servings: Int
    var method: String? // a step a line
    var foods: [Food]

    var steps: [String] { (method ?? "").split(separator: "\n").map(String.init).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty } }

    // What was eaten of it as one food: "Chicken pasta (1.25 servings)", with its share of the totals
    func serving(_ eaten: Double = 1) -> Food {
        func share(_ part: KeyPath<Food, Double>) -> Double { foods.total(part) * eaten / Double(max(1, servings)) }
        return Food(
            name: eaten == 1 ? String(localized: "\(name) (1 serving)") : String(localized: "\(name) (\(plain(eaten)) servings)"),
            kcal: share(\.kcal).rounded(), proteinG: tenth(share(\.proteinG)), carbsG: tenth(share(\.carbsG)), fatG: tenth(share(\.fatG)))
    }

    // Servings eaten as typed. The API takes up to 10,000 kcal and 2,000 g of a macro as one food
    func check(eaten text: String) -> Check {
        guard !text.isEmpty else { return Check(error: String(localized: "Enter the servings eaten.")) }
        let range = Check(text, 0.1...20, String(localized: "Servings eaten must be 0.1 to 20.")), food = serving(Double(text) ?? 0)
        guard range.error == nil, food.kcal > 10_000 || [food.proteinG, food.carbsG, food.fatG].contains(where: { $0 > 2000 }) else { return range }
        return Check(error: String(localized: "That's over 10,000 kcal or 2,000 g of a macro. Log fewer."), wait: false)
    }
}

// POST and PUT /me/recipes
struct NewRecipe: Encodable, Equatable {
    var name = ""
    var servings = "1"
    var foods: [Food] = []
    var method = ""
    var clientId = newId() // the server makes it once, however many times it's sent

    init(_ recipe: Recipe? = nil) {
        guard let recipe else { return }
        (name, servings, foods, method) = (recipe.name, String(recipe.servings), recipe.foods, recipe.method ?? "")
    }

    var nameError: String? { name.trimmingCharacters(in: .whitespaces).isEmpty ? String(localized: "Enter a name for the recipe.") : nil }
    var servingsCheck: Check {
        servings.isEmpty ? Check(error: String(localized: "Enter how many servings it makes.")) : Check(servings, 1...50, String(localized: "Servings must be 1 to 50."))
    }
    var isRight: Bool { nameError == nil && servingsCheck.error == nil && !foods.isEmpty }
    var serving: Food { Recipe(name: name, servings: Int(servings) ?? 1, foods: foods).serving() }

    private enum Key: CodingKey { case name, servings, foods, method, clientId }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Key.self)
        try c.encode(name.trimmingCharacters(in: .whitespaces), forKey: .name)
        try c.encode(Int(servings) ?? 1, forKey: .servings)
        try c.encode(foods, forKey: .foods)
        try c.encode(method, forKey: .method)
        try c.encode(clientId, forKey: .clientId)
    }
}
