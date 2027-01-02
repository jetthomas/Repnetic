import Foundation

// GET /me/health: the answers behind the calorie target, each of them optional
struct Profile: Codable, Equatable {
    enum Goal: String, Codable, CaseIterable { case lose, maintain, leanBulk = "lean_bulk", bulk }
    enum Sex: String, Codable, CaseIterable { case female, male }

    var goal: Goal?
    var birthDate: String? // YYYY-MM-DD
    var sex: Sex?
    var heightCm: Double?
    var activity: Int? // 1 (sedentary) to 5 (very active)
    var kcalTarget: Int?
    // Their own macros, all three or none
    var proteinTargetG: Int?
    var carbsTargetG: Int?
    var fatTargetG: Int?
    var weightKg: Double?

    // As the form was opened, so an old one can't undo what their PT or another device has set since
    struct Was: Encodable {
        var goal: Goal?
        var kcalTarget, proteinTargetG, carbsTargetG, fatTargetG: Int?
    }
    var was: Was { Was(goal: goal, kcalTarget: kcalTarget, proteinTargetG: proteinTargetG, carbsTargetG: carbsTargetG, fatTargetG: fatTargetG) }

    var ownMacros: [Int] { [proteinTargetG, carbsTargetG, fatTargetG].compactMap { $0 } }

    mutating func takeTargets(from other: Profile) {
        (goal, kcalTarget) = (other.goal, other.kcalTarget)
        (proteinTargetG, carbsTargetG, fatTargetG) = (other.proteinTargetG, other.carbsTargetG, other.fatTargetG)
    }
}

// Daily calories and macros for a profile: the website's sums (gym-web/src/targets.js), checked against it
// by CaloriesTests.swift
struct Targets: Equatable {
    // Why an estimate is higher than the answers came to
    enum Raised: Equatable { case toLeast(from: Int, least: Int), under18 }

    static let own = 800.0...10_000.0 // the calories a member may set
    private static let activity = [1.2, 1.375, 1.55, 1.725, 1.9]
    private static let adjust: [Profile.Goal: Double] = [.lose: -500, .maintain: 0, .leanBulk: 250, .bulk: 500]

    var kcal, proteinG, carbsG, fatG: Int
    var raised: Raised?

    static func kcal(protein: Double, carbs: Double, fat: Double) -> Double { 4 * protein + 4 * carbs + 9 * fat }

    init(kcal: Int, proteinG: Int, carbsG: Int, fatG: Int) { (self.kcal, self.proteinG, self.carbsG, self.fatG) = (kcal, proteinG, carbsG, fatG) }

    // nil: not enough to work it out. Their own macros win, then their own calories, then an estimate
    // (the Mifflin-St Jeor formula)
    init?(_ p: Profile, today: String = Day.today) {
        if let protein = p.proteinTargetG, let carbs = p.carbsTargetG, let fat = p.fatTargetG {
            self.init(kcal: 4 * protein + 4 * carbs + 9 * fat, proteinG: protein, carbsG: carbs, fatG: fat)
            return
        }
        var raised: Raised?
        let kcal: Double
        if let own = p.kcalTarget, own > 0 {
            kcal = Double(own)
        } else {
            guard let weight = p.weightKg, let height = p.heightCm, let born = p.birthDate, let level = p.activity, Self.activity.indices.contains(level - 1),
                let years = Day.years(from: born, to: today) else { return nil }
            // A constant per sex; "prefer not to say" uses the midpoint
            let resting = 10 * weight + 6.25 * height - 5 * Double(years) + (p.sex == .male ? 5 : p.sex == .female ? -161 : -78)
            func day(_ adjust: Double) -> Double { ((resting * Self.activity[level - 1] + adjust) / 10).rounded() * 10 }
            let from = day(p.goal.flatMap { Self.adjust[$0] } ?? 0)
            let least = p.sex == .female ? 1200.0 : 1500 // the higher one with no sex given: the safer mistake
            let under18 = years < 18 && p.goal == .lose // nothing comes off
            kcal = max(least, under18 ? day(0) : from)
            if kcal > from { raised = under18 ? .under18 : .toLeast(from: Int(from), least: Int(least)) }
        }
        // 25% fat; 2 g of protein a kg, or 30% of the calories, but no more than the fat leaves room for; the rest carbs
        let fat = (kcal * 0.25 / 9).rounded()
        let protein = min(((kcal - fat * 9) / 4).rounded(.down), (p.weightKg.map { 2 * $0 } ?? kcal * 0.3 / 4).rounded())
        let carbs = max(0, ((kcal - protein * 4 - fat * 9) / 4).rounded())
        self.init(kcal: Int(kcal), proteinG: Int(protein), carbsG: Int(carbs), fatG: Int(fat))
        self.raised = raised
    }
}

// A day as YYYY-MM-DD, which is how the API files food, in the phone's own time zone
nonisolated enum Day {
    private static var calendar: Calendar { Calendar(identifier: .gregorian) } // a kept one stays in the time zone it was made in

    static var today: String { of(.now) }

    static func of(_ date: Date) -> String {
        let d = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", d.year!, d.month!, d.day!)
    }

    // At noon, so a daylight-saving change can't land it on the wrong day
    static func date(_ day: String) -> Date? {
        let n = day.split(separator: "-").compactMap { Int($0) }
        return n.count == 3 ? calendar.date(from: DateComponents(year: n[0], month: n[1], day: n[2], hour: 12)) : nil
    }

    static func add(_ days: Int, to day: String) -> String {
        date(day).flatMap { calendar.date(byAdding: .day, value: days, to: $0) }.map(of) ?? day
    }

    static func years(from born: String, to today: String) -> Int? {
        guard let born = date(born), let today = date(today) else { return nil }
        return calendar.dateComponents([.year], from: born, to: today).year
    }
}
