import Foundation
import Observation

struct FoodEntry: Codable, Equatable, Identifiable {
    var id: Int
    var meal: Meal
    var food: Food

    private enum Keys: CodingKey { case id, meal }

    // The API has the food's own fields beside these
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        (id, meal) = (try c.decode(Int.self, forKey: .id), try c.decode(Meal.self, forKey: .meal))
        food = try Food(from: decoder)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(id, forKey: .id)
        try c.encode(meal, forKey: .meal)
        try food.encode(to: encoder)
    }
}

struct SavedMeal: Codable, Equatable, Identifiable {
    var id: Int
    var name: String
    var foods: [Food]
}

// Foods logged to a meal that haven't reached the server
struct WaitingFoods: Queued, Equatable {
    struct Body: Codable, Equatable {
        var date: String
        var meal: Meal
        var foods: [Food]
        var clientId = newId()
    }

    var body: Body
    var refused: String?
    var clientId: String { body.clientId }
}

// A food on the day's list. `entry` nil: still on its way to the server
struct DayFood: Identifiable, Equatable {
    var id: String
    var meal: Meal
    var food: Food
    var entry: FoodEntry?
}

// One member's calories: the target, the days, the water, and the foods waiting to upload. What was last
// loaded is kept on the phone, so the page opens with no signal, and a food logged then goes up later
@Observable
final class Calories {
    private struct LoadedDay: Codable { var date: String, entries: [FoodEntry], before: [FoodEntry] }
    private struct Water: Codable { var date: String, ml: Int }

    private(set) var profile: Profile? // nil: nothing saved yet
    private(set) var hasProfile = false // whether the above is known
    private(set) var skipsTarget: Bool // they log food without one. Kept on this phone only
    private(set) var savedMeals: [SavedMeal]
    private(set) var recent: [Meal: [Food]]
    private(set) var library: FoodLibrary?
    private(set) var swaps: Swaps?
    private(set) var recipes: [Recipe]? // the member's own, with Plus
    private(set) var readyRecipes: [Recipe] = []
    private var day: LoadedDay?
    private var delivered: [WaitingFoods] = [] // on the server, but not in `day` yet
    private var water: Water?
    @ObservationIgnored private var wanted: String? // the day last asked for, so a slow answer about another can't replace it

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let userId: String
    @ObservationIgnored private lazy var outbox = Outbox<WaitingFoods>(session, file: "foods", path: "/me/food/many") { [weak self] in
        self?.delivered.append($0)
    } onEmptied: { [weak self] in
        guard let self, let date = self.wanted ?? self.day?.date else { return }
        Task { try? await self.load(date) }
    }
    // Water saves wait their turn. A day's round goes up when one of its saves fails, which drops the taps queued behind it
    @ObservationIgnored private var lastWater: Task<Void, any Error>?
    @ObservationIgnored private var waterRound: [String: Int] = [:]
    @ObservationIgnored private var waterTaps = 0

    init(_ session: Session) {
        self.session = session
        userId = session.userId
        skipsTarget = UserDefaults.standard.bool(forKey: "skips-target-\(session.userId)")
        savedMeals = Kept.read([SavedMeal].self, "meals-\(session.userId)") ?? []
        recent = Kept.read([Meal: [Food]].self, "recent-foods-\(session.userId)") ?? [:]
        day = Kept.read(LoadedDay.self, "day-\(session.userId)")
        if let kept = Kept.read(Profile?.self, "health-\(session.userId)") { (profile, hasProfile) = (kept, true) }
    }

    // MARK: The target

    var target: Targets? { profile.flatMap { Targets($0) } }

    func skipTarget(_ skips: Bool) {
        skipsTarget = skips
        UserDefaults.standard.set(skips, forKey: "skips-target-\(userId)")
    }

    func loadProfile() async throws {
        profile = try await session.get("/me/health")
        hasProfile = true
        Kept.write(profile, "health-\(userId)")
    }

    // `was`: the profile the form opened with. `weighedIn`: the weight was typed, so it's today's weigh-in
    func save(_ answers: Profile, was: Profile?, weighedIn: Bool) async throws {
        struct Body: Encodable {
            let answers: Profile, today: String?, was: Profile.Was
            enum Keys: CodingKey { case today, was }

            func encode(to encoder: Encoder) throws {
                try answers.encode(to: encoder)
                var c = encoder.container(keyedBy: Keys.self)
                try c.encodeIfPresent(today, forKey: .today)
                try c.encode(was, forKey: .was)
            }
        }
        try await session.send("PUT", "/me/health", Body(answers: answers, today: weighedIn ? Day.today : nil, was: was?.was ?? .init()))
        try await loadProfile()
    }

    // The first time. Targets their PT set in the meantime stay, and the member's answers go in beside them
    func saveFirst(_ answers: Profile, was: Profile?, weighedIn: Bool) async throws {
        do {
            try await save(answers, was: was, weighedIn: weighedIn)
        } catch let error as ApiError where error.status == 409 {
            try await loadProfile()
            var both = answers
            if let profile { both.takeTargets(from: profile) }
            try await save(both, was: profile, weighedIn: weighedIn)
        }
    }

    // The answers, the weights, the measurements, the water, the saved meals and every food
    func deleteHealthData() async throws {
        try await session.delete("/me/health")
        (profile, day, water, delivered, savedMeals, recent) = (nil, nil, nil, [], [], [:])
        for name in ["health", "day", "meals", "recent-foods"] { Kept.remove("\(name)-\(userId)") }
        for item in outbox.items { outbox.drop(item) }
    }

    // MARK: The day

    // The day before too, for Copy previous day. That's only a shortcut, so the day loads without it
    func load(_ date: String) async throws {
        wanted = date
        let before = delivered
        async let previous: [FoodEntry]? = try? session.get("/me/food?date=\(Day.add(-1, to: date))")
        let entries: [FoodEntry] = try await session.get("/me/food?date=\(date)")
        let loaded = LoadedDay(date: date, entries: entries, before: await previous ?? [])
        guard !Task.isCancelled, wanted == date else { return }
        day = loaded
        delivered.removeAll(where: before.contains)
        if date == Day.today { Kept.write(loaded, "day-\(userId)") }
    }

    func isLoaded(_ date: String) -> Bool { day?.date == date }

    // The server's foods, then those on their way
    func foods(on date: String) -> [DayFood] {
        let logged = day?.date == date ? day!.entries.map { DayFood(id: "\($0.id)", meal: $0.meal, food: $0.food, entry: $0) } : []
        let coming = (delivered + outbox.waiting).filter { $0.body.date == date }.flatMap { item in
            item.body.foods.enumerated().map { i, food in DayFood(id: "\(item.clientId)-\(i)", meal: item.body.meal, food: food) }
        }
        return logged + coming
    }

    func before(_ date: String, _ meal: Meal) -> [Food] {
        day?.date == date ? day!.before.filter { $0.meal == meal }.map(\.food) : []
    }

    // On screen at once, and on this phone until the server has it
    func log(_ foods: [Food], to meal: Meal, on date: String) throws {
        guard outbox.add(WaitingFoods(body: .init(date: date, meal: meal, foods: foods))) else {
            throw ApiError(message: String(localized: "Your phone's storage is full. Free some space, then try again."))
        }
        outbox.send()
    }

    func send() { outbox.send() }

    var isStuck: Bool { outbox.isStuck && !outbox.waiting.isEmpty }
    var refused: WaitingFoods? { outbox.refused }
    func discardRefused() { if let refused { outbox.drop(refused) } }

    func change(_ entry: FoodEntry, to food: Food, on date: String) async throws {
        struct Body: Encodable {
            let date: String, meal: Meal, food: Food
            enum Keys: CodingKey { case date, meal }

            func encode(to encoder: Encoder) throws {
                try food.encode(to: encoder)
                var c = encoder.container(keyedBy: Keys.self)
                try c.encode(date, forKey: .date)
                try c.encode(meal, forKey: .meal)
            }
        }
        try await session.send("PUT", "/me/food/\(entry.id)", Body(date: date, meal: entry.meal, food: food))
        if day?.date == date, let i = day?.entries.firstIndex(where: { $0.id == entry.id }) { day?.entries[i].food = food }
    }

    // Gone at once; back where it was if the delete fails
    func remove(_ entry: FoodEntry) async throws {
        let date = day?.date
        guard let at = day?.entries.firstIndex(of: entry) else { return }
        day?.entries.remove(at: at)
        do {
            try await session.delete("/me/food/\(entry.id)")
        } catch {
            if day?.date == date, day?.entries.contains(where: { $0.id == entry.id }) == false {
                day!.entries.insert(entry, at: min(at, day!.entries.count))
            }
            throw error
        }
    }

    // MARK: Shortcuts in the food sheet, which works without them

    func loadShortcuts(_ meal: Meal) async {
        async let meals: [SavedMeal]? = try? session.get("/me/meals")
        async let foods: [Food]? = try? session.get("/me/food/recent?meal=\(meal.rawValue)")
        if let meals = await meals {
            savedMeals = meals
            Kept.write(meals, "meals-\(userId)")
        }
        if let foods = await foods {
            recent[meal] = foods
            Kept.write(recent, "recent-foods-\(userId)")
        }
    }

    func loadLibrary() async {
        guard library == nil else { return }
        let read = await FoodLibrary.shared.value
        (library, swaps) = (read, Swaps(read))
        readyRecipes = try! JSONDecoder().decode([Recipe].self, from: read.recipes).map(\.translated)
    }

    // `id`: the same again when it's a second try
    func saveMeal(_ foods: [Food], id: String = newId()) async throws {
        struct Body: Encodable { let name: String, foods: [Food], clientId: String }
        try await session.send("POST", "/me/meals", Body(name: foods.mealName, foods: foods, clientId: id))
    }

    func removeSaved(_ meal: SavedMeal) async throws {
        guard let at = savedMeals.firstIndex(of: meal) else { return }
        savedMeals.remove(at: at)
        do {
            try await session.delete("/me/meals/\(meal.id)")
            Kept.write(savedMeals, "meals-\(userId)")
        } catch {
            if !savedMeals.contains(where: { $0.id == meal.id }) { savedMeals.insert(meal, at: min(at, savedMeals.count)) }
            throw error
        }
    }

    // Per 100 g; nil: the food database doesn't have it. Plus only
    func lookUp(barcode: String) async throws -> Food? {
        do { return try await session.get("/food/barcode/\(barcode)") } catch let error as ApiError where error.status == 404 { return nil }
    }

    // MARK: Recipes

    func loadRecipes() async throws { recipes = try await session.get("/me/recipes") }

    // `id` nil: a new one
    func saveRecipe(_ recipe: NewRecipe, id: Int?) async throws {
        try await session.send(id == nil ? "POST" : "PUT", id.map { "/me/recipes/\($0)" } ?? "/me/recipes", recipe)
        recipes = nil // so a tap can't open one as it was before the change
        try? await loadRecipes()
    }

    // Gone at once; back in its place if the delete fails
    func remove(_ recipe: Recipe) async throws {
        let before = recipes
        recipes?.removeAll { $0.id == recipe.id }
        do { try await session.delete("/me/recipes/\(recipe.id ?? 0)") } catch {
            recipes = before
            throw error
        }
    }

    // MARK: Water

    func water(on date: String) -> Int? { water?.date == date ? water?.ml : nil }

    func loadWater(_ date: String) async throws {
        let taps = waterTaps
        let loaded: Water = try await session.get("/me/water?date=\(date)")
        if taps == waterTaps, !Task.isCancelled { water = loaded } // a tap since is newer than this
    }

    // Shown at once, and the change (not the new total, which would undo another device's) saved after the taps
    // before it. If a save fails, the total goes back to what it was before that tap
    func addWater(_ ml: Int, on date: String) async throws {
        struct Body: Encodable { let date: String, ml: Int, clientId = newId() }
        guard let before = water(on: date) else { return }
        water?.ml = max(0, before + ml)
        waterTaps += 1
        let tap = waterTaps, round = waterRound[date, default: 0], earlier = lastWater
        let mine = Task {
            _ = await earlier?.result
            guard round == waterRound[date, default: 0] else { return }
            do {
                let saved: Water = try Api.read(try await session.send("POST", "/me/water", Body(date: date, ml: ml)))
                if tap == waterTaps, water?.date == date { water = saved } // the server's, once no tap is waiting that it doesn't count
            } catch {
                waterRound[date] = round + 1
                if water?.date == date { water?.ml = before }
                throw error
            }
        }
        lastWater = mine
        try await mine.value
    }
}
