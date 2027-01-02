import Combine
import SwiftUI

// Today's calories: what's left, the macros, then each meal. Without a target yet, the steps to set one
struct CaloriesScreen: View {
    @Environment(Calories.self) private var calories
    @State private var message = ""

    var body: some View {
        Group {
            if calories.hasProfile, calories.target == nil, !calories.skipsTarget {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        Text("Calories").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                        TargetSteps(profile: calories.profile)
                        RecipesRow()
                        if calories.profile != nil { DeleteHealthData() }
                    }
                    .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
                }
                .scrollDismissesKeyboard(.interactively)
            } else {
                CaloriesDay(profileMessage: message, reload: loadProfile)
            }
        }
        .background(Color.page)
        .task { await untilConnected(loadProfile) }
        .task { await calories.loadLibrary() }
    }

    private func loadProfile() async -> Bool {
        do {
            try await calories.loadProfile()
            message = ""
            return true
        } catch {
            if !Task.isCancelled { message = error.localizedDescription }
            return isAnswer(error)
        }
    }
}

// Loads, and again every 30 seconds until there's a connection
func untilConnected(_ load: () async -> Bool) async {
    while await !load(), !Task.isCancelled { try? await Task.sleep(for: .seconds(30)) }
}

func isAnswer(_ error: Error) -> Bool { (error as? ApiError)?.status != nil }

private struct CaloriesDay: View {
    private enum Open: Identifiable {
        case more, date, target, add(Meal), meal(Meal), food(DayFood), edit(FoodEntry)

        var id: String {
            switch self {
            case .more: "more"
            case .date: "date"
            case .target: "target"
            case .add(let meal): "add-\(meal)"
            case .meal(let meal): "meal-\(meal)"
            case .food(let food): "food-\(food.id)"
            case .edit(let entry): "edit-\(entry.id)"
            }
        }
    }

    let profileMessage: String
    let reload: () async -> Bool
    @Environment(Calories.self) private var calories
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.colorScheme) private var scheme
    @State private var today = Day.today
    @State private var past: String? // a past day picked; nil is today, which moves on by itself after midnight
    @State private var open: Open?
    @State private var message = ""
    @State private var mealNote: (meal: Meal, text: String, wrong: Bool)?
    @State private var saving: Meal?
    @State private var logged = 0 // each food logged buzzes
    @State private var swiped: String? // the food dragged open
    @State private var gone: Gone?

    private struct Gone: Equatable { let entry: FoodEntry, date: String }

    private var date: String { past ?? today }
    private var target: Targets? { calories.target }

    var body: some View {
        let foods = calories.foods(on: date)
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                head
                if let shown = [message, profileMessage].first(where: { !$0.isEmpty }) {
                    Text(verbatim: shown).archivo(14).foregroundStyle(Color.wrong)
                }
                if calories.isStuck {
                    Text("Foods waiting to upload. They're safe on this phone and go up once there's signal.").archivo(14).foregroundStyle(Color.quiet)
                }
                if let refused = calories.refused {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("A food you logged couldn't be saved: \(refused.refused ?? "")").archivo(14).foregroundStyle(Color.wrong)
                        Button("Discard it") { calories.discardRefused() }.buttonStyle(PillButton())
                    }
                }
                summary(foods.map(\.food))
                if let raised = target?.raised { TargetNote(raised: raised).frame(maxWidth: .infinity, alignment: .leading).padding(20).panel() }
                VStack(spacing: 0) {
                    ForEach(Meal.allCases, id: \.self) { meal in section(meal, foods.filter { $0.meal == meal }) }
                }
                RecipesRow()
                if calories.isLoaded(date) { SwapsCard(date: date, foods: foods, say: { message = $0 }) }
                WaterCard(date: date)
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .refreshable {
            _ = await reload()
            _ = await load()
        }
        .task(id: date) { await untilConnected(load) }
        .onChange(of: scenePhase) { today = Day.today }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in today = Day.today }
        .sensoryFeedback(.success, trigger: logged)
        .overlay(alignment: .bottom) {
            if let gone {
                UndoBar(text: String(localized: "\(gone.entry.food.name) deleted")) { undo(gone) }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(gone == nil ? .move : .bounce, value: gone)
        .task(id: gone) {
            guard let now = gone else { return }
            AccessibilityNotification.Announcement(String(localized: "\(now.entry.food.name) deleted")).post()
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { gone = nil }
        }
        .sheet(item: $open, content: sheet)
    }

    private func load() async -> Bool {
        do {
            try await calories.load(date)
            message = ""
            return true
        } catch {
            if !Task.isCancelled { message = error.localizedDescription }
            return isAnswer(error)
        }
    }

    private func go(to day: String) {
        mealNote = nil
        past = day < today ? day : nil
    }

    // MARK: The top

    private var dayName: String {
        guard let day = Day.date(date) else { return date }
        let style = Date.FormatStyle.dateTime.weekday(.abbreviated).day().month(.abbreviated)
        return day.formatted(date.prefix(4) == today.prefix(4) ? style : style.year())
    }

    private var head: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .bottom, spacing: 8) {
                title
                Spacer(minLength: 0)
                days
            }
            VStack(alignment: .leading, spacing: 8) { title; days } // the largest text sizes
        }
    }

    private var title: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: dayName).archivo(14, weight: 500).foregroundStyle(Color.quiet)
            Text(date == today ? "Today" : "Calories").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink)
        }
        .fixedSize().accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
    }

    private var days: some View {
        HStack(spacing: 4) {
            step("Prev") { go(to: Day.add(-1, to: date)) }.accessibilityLabel("Previous day")
            Button { open = .date } label: {
                Image(systemName: "calendar").font(.system(size: 17)).foregroundStyle(Color.ink).frame(width: 44, height: 44)
                    .overlay { Circle().strokeBorder(Color.fieldEdge) }.contentShape(.circle)
            }
            .buttonStyle(.plain).accessibilityLabel("Pick a day")
            step("Next") { go(to: Day.add(1, to: date)) }.accessibilityLabel("Next day").disabled(date == today).opacity(date == today ? 0.5 : 1)
            Button { open = .more } label: {
                Image(systemName: "ellipsis").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityLabel("More").padding(.trailing, -12)
        }
        .fixedSize()
    }

    private func step(_ text: LocalizedStringKey, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).archivo(15, weight: 600).foregroundStyle(Color.ink).padding(.horizontal, 14).frame(minHeight: 44)
                .overlay { Capsule().strokeBorder(Color.fieldEdge) }.contentShape(.capsule)
        }
        .buttonStyle(.plain)
    }

    // MARK: What's left

    // Grey in place of the numbers until they're known, rather than a made-up 0
    private func summary(_ foods: [Food]) -> some View {
        let goal = target ?? Targets(kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60)
        let skips = calories.hasProfile && target == nil
        let ready = (target != nil || skips) && (calories.isLoaded(date) || !foods.isEmpty || !message.isEmpty)
        let eaten = foods.total(\.kcal), left = Double(goal.kcal) - eaten
        return VStack(spacing: 16) {
            if skips {
                VStack(spacing: 4) {
                    Text(verbatim: whole(eaten)).archivo(40, weight: 700).monospacedDigit().tracking(-1).foregroundStyle(Color.ink)
                        .contentTransition(.numericText(value: eaten)).lineLimit(1).minimumScaleFactor(0.5)
                    Text("kcal eaten").archivo(14, weight: 500).foregroundStyle(Color.quiet)
                }
                Button("Set a target") { calories.skipTarget(false) }.buttonStyle(PillButton())
            } else {
                ZStack {
                    Ring(part: ready ? eaten / Double(goal.kcal) : 0)
                    VStack(spacing: 4) {
                        Text(verbatim: whole(abs(left))).archivo(40, weight: 700).monospacedDigit().tracking(-1).foregroundStyle(Color.ink)
                            .contentTransition(.numericText(value: left)).lineLimit(1).minimumScaleFactor(0.5)
                        Text(left < 0 ? "kcal over" : "kcal left").archivo(14, weight: 500).foregroundStyle(Color.quiet)
                    }
                    .padding(.horizontal, 24)
                }
                .frame(width: 196, height: 196)
                Text("Eaten \(bold(eaten)) of \(bold(Double(goal.kcal))) kcal").archivo(16).monospacedDigit().foregroundStyle(Color.ink)
            }
            Color.cardEdge.frame(height: 1).padding(.top, 4)
            MacroMeters(foods: foods, target: skips ? nil : goal)
        }
        .frame(maxWidth: .infinity).padding(20).panel()
        .redacted(reason: ready ? [] : .placeholder)
        .animation(.easeInOut(duration: 0.25), value: eaten).fillsOnce(.calories, when: ready && !foods.isEmpty)
        .accessibilityHidden(!ready)
    }

    private func bold(_ n: Double) -> Text { Text(verbatim: whole(n)).font(Archivo.font(16, 700, 100, typeSize)) }

    // MARK: The meals

    private func section(_ meal: Meal, _ foods: [DayFood]) -> some View {
        let kcal = foods.map(\.food).total(\.kcal)
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 16) {
                Button { open = .meal(meal) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: meal.name).archivo(19, weight: 700).foregroundStyle(Color.ink)
                        Text(saving == meal ? "Saving…" : "\(whole(kcal)) kcal").archivo(14).foregroundStyle(Color.quiet)
                            .redacted(reason: calories.isLoaded(date) || !foods.isEmpty || !message.isEmpty ? [] : .placeholder)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                }
                .buttonStyle(.plain).allowsHitTesting(!foods.isEmpty).accessibilityAddTraits(.isHeader)
                .accessibilityRemoveTraits(foods.isEmpty ? .isButton : [])
                Button { open = .add(meal) } label: {
                    Image(systemName: "plus").font(.system(size: 18, weight: .medium)).foregroundStyle(Color.ink).frame(width: 44, height: 44)
                        .overlay { Circle().strokeBorder(Color.fieldEdge) }.contentShape(.circle)
                }
                .buttonStyle(.plain).accessibilityLabel("Add food to \(meal.name)")
            }
            ForEach(foods) { food in
                let row = Button { if swiped == nil { open = .food(food) } else { swiped = nil } } label: {
                    HStack(spacing: 16) {
                        Text(verbatim: food.food.name).archivo(15).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Text(verbatim: whole(food.food.kcal)).archivo(15).monospacedDigit().foregroundStyle(Color.quiet)
                            .accessibilityLabel("\(whole(food.food.kcal)) kcal")
                    }
                    .padding(.vertical, 8).frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                // One still waiting to upload can't be deleted yet
                if let entry = food.entry { row.modifier(SwipeToDelete(id: food.id, opened: $swiped) { remove(entry) }).transition(.opacity) } else { row.transition(.opacity) }
            }
            let before = calories.before(date, meal)
            if foods.isEmpty, !before.isEmpty {
                Button("Copy previous day") { log(before, to: meal) }.buttonStyle(TextButton()).foregroundStyle(Color.quiet)
            }
            if let mealNote, mealNote.meal == meal {
                Text(verbatim: mealNote.text).archivo(14).foregroundStyle(mealNote.wrong ? Color.wrong : Color.quiet).padding(.top, 4)
            }
        }
        .padding(.vertical, 12)
        .overlay(alignment: .bottom) { Color.cardEdge.frame(height: 1) }
        .animation(.move, value: foods.map(\.id))
    }

    private func log(_ foods: [Food], to meal: Meal) {
        mealNote = nil
        do {
            try calories.log(foods, to: meal, on: date)
            logged += 1
        } catch {
            mealNote = (meal, error.localizedDescription, true)
        }
    }

    private func saveAsMeal(_ meal: Meal, _ foods: [Food]) {
        mealNote = nil
        saving = meal
        Task {
            defer { saving = nil }
            do {
                try await calories.saveMeal(foods)
                mealNote = (meal, String(localized: "Saved to My foods. Tap + on a meal to log it again."), false)
            } catch {
                mealNote = (meal, error.localizedDescription, true)
            }
        }
    }

    // MARK: The sheets

    @ViewBuilder private func sheet(_ sheet: Open) -> some View {
        switch sheet {
        case .more:
            MenuSheet(title: dayName, actions: [
                target == nil ? MenuAction(label: String(localized: "Set a target")) { calories.skipTarget(false) }
                    : MenuAction(label: String(localized: "Edit target"), hint: target.map { String(localized: "\(whole(Double($0.kcal))) kcal") }) { open = .target },
            ] + (calories.isLoaded(date) ? [MenuAction(label: String(localized: "Export image"), run: exportImage)] : []))
        case .date:
            DateSheet(day: date, today: today, pick: go)
        case .target:
            if let profile = calories.profile { TargetForm(profile: profile) }
        case .add(let meal):
            FoodSheet(meal: meal, date: date) { logged += 1 }
        case .edit(let entry):
            FoodSheet(meal: entry.meal, date: date, entry: entry) { logged += 1 }
        case .meal(let meal):
            let foods = calories.foods(on: date).filter { $0.meal == meal }.map(\.food)
            MenuSheet(title: meal.name, actions: [
                MenuAction(label: String(localized: "Save as meal")) { saveAsMeal(meal, foods) },
                MenuAction(label: String(localized: "Add food")) { open = .add(meal) },
            ]) { MacroFacts(foods: foods) }
        case .food(let food):
            MenuSheet(title: food.food.name, actions: food.entry.map { entry in
                [
                    MenuAction(label: String(localized: "Edit")) { open = .edit(entry) },
                    MenuAction(label: String(localized: "Remove"), danger: true) { remove(entry) },
                ]
            } ?? []) {
                MacroFacts(foods: [food.food])
                if food.entry == nil { Text("Waiting to upload. You can change it once it's up.").archivo(14).foregroundStyle(Color.quiet) }
            }
        }
    }

    private func exportImage() {
        let card = CaloriesPicture(date: Day.date(date) ?? .now, foods: calories.foods(on: date), target: target)
        if let file = picture(of: card, named: "calories-\(date)", scheme) { share(file) } else { message = String(localized: "Couldn't make the image. Try again.") }
    }

    private func remove(_ entry: FoodEntry) {
        (message, swiped, gone) = ("", nil, nil)
        let date = date
        Task {
            do {
                try await calories.remove(entry)
                gone = Gone(entry: entry, date: date) // only now: a delete that failed has put it back itself
            } catch { message = error.localizedDescription }
        }
    }

    // Logged again, so it goes last in its meal
    private func undo(_ food: Gone) {
        gone = nil
        do { try calories.log([food.entry.food], to: food.entry.meal, on: food.date) } catch { message = error.localizedDescription }
    }
}

// The phone's own calendar, up to today
private struct DateSheet: View {
    let day: String
    let today: String
    let pick: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var date = Date()

    var body: some View {
        VStack(spacing: 12) {
            DatePicker("Pick a day", selection: $date, in: ...(Day.date(today) ?? .now), displayedComponents: .date)
                .datePickerStyle(.graphical).labelsHidden().tint(Color.plateRed)
            if day != today {
                Button("Go to today") { pick(today); dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
        .padding(20).padding(.top, 12)
        .presentationDetents([.height(day == today ? 420 : 490)]).presentationDragIndicator(.visible).presentationBackground(Color.card)
        .onAppear { date = Day.date(day) ?? .now }
        .onChange(of: date) {
            let picked = Day.of(date)
            guard picked != day else { return }
            pick(picked)
            dismiss()
        }
    }
}

// Fills clockwise from the top
struct Ring: View {
    let part: Double
    @Environment(\.filled) private var filled

    var body: some View {
        ZStack {
            Circle().inset(by: 6).stroke(Color.muted, lineWidth: 12)
            // Left out at 0, where its round end would still draw a dot
            if part > 0 {
                Circle().inset(by: 6).trim(from: 0, to: min(1, part) * filled).stroke(Color.ink, style: .init(lineWidth: 12, lineCap: .round)).rotationEffect(.degrees(-90)).environment(\.layoutDirection, .leftToRight)
            }
        }
        .accessibilityHidden(true)
    }
}

// How much of each macro's goal is eaten, or only how much with no target
struct MacroMeters: View {
    let foods: [Food]
    let target: Targets?

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            macro("Protein", foods.total(\.proteinG), target?.proteinG, .plateBlue)
            macro("Carbs", foods.total(\.carbsG), target?.carbsG, .plateYellow)
            macro("Fat", foods.total(\.fatG), target?.fatG, .plateGreen)
        }
    }

    private func macro(_ name: LocalizedStringKey, _ eaten: Double, _ goal: Int?, _ colour: Color) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(name).archivo(13, weight: 600).foregroundStyle(Color.ink)
            if let goal { Meter(part: goal == 0 ? 0 : eaten / Double(goal), colour: colour) }
            Text(verbatim: goal.map { "\(whole(eaten)) / \($0) g" } ?? "\(whole(eaten)) g").archivo(13).monospacedDigit().foregroundStyle(Color.quiet).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }
}

struct Meter: View {
    let part: Double
    var colour = Color.ink
    @Environment(\.filled) private var filled

    var body: some View {
        GeometryReader { size in
            Capsule().fill(Color.muted).overlay(alignment: .leading) {
                Capsule().fill(colour).frame(width: size.size.width * min(1, max(0, part)) * filled)
            }
            .clipShape(.capsule)
        }
        .frame(height: 8).accessibilityHidden(true)
    }
}

// To the recipes, once they're switched on in Account
private struct RecipesRow: View {
    @Environment(Workouts.self) private var workouts
    @AppStorage("show-recipes") private var shows = false

    var body: some View {
        if shows {
            NavigationLink(value: AppPage.recipes) {
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Recipes").archivo(19, weight: 700).foregroundStyle(Color.ink)
                        Text(workouts.plus ? "Your own and high-protein ones" : "Part of Repnetic Plus").archivo(14).foregroundStyle(Color.quiet)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    Text("Open").archivo(15, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
                }
                .padding(.bottom, 12).frame(minHeight: 58).overlay(alignment: .bottom) { Color.cardEdge.frame(height: 1) }.contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
    }
}

// Calories, protein, carbs and fat side by side, the macros in their colours. `rounded`: whole grams
struct MacroFacts: View {
    let foods: [Food]
    var rounded = false

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            fact("kcal", whole(foods.total(\.kcal)), .ink)
            fact("Protein", "\(gram(\.proteinG)) g", .plateBlue)
            fact("Carbs", "\(gram(\.carbsG)) g", .plateYellow)
            fact("Fat", "\(gram(\.fatG)) g", .plateGreen)
        }
    }

    private func gram(_ part: KeyPath<Food, Double>) -> String { rounded ? whole(foods.total(part)) : grams(foods.total(part)) }

    private func fact(_ name: LocalizedStringKey, _ value: String, _ colour: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(name).archivo(13).foregroundStyle(Color.quiet)
            Text(verbatim: value).archivo(22, weight: 700).monospacedDigit().foregroundStyle(colour).lineLimit(1).minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }
}

// MARK: Better swaps

// When the day has a food that's low in protein and high in fat: a swap for it, and high-protein meals to log in one tap
private struct SwapsCard: View {
    let date: String
    let foods: [DayFood]
    let say: (String) -> Void
    @Environment(Calories.self) private var calories
    @State private var loading = false

    var body: some View {
        if let swaps = calories.swaps, foods.contains(where: { $0.food.isWorthSwapping }) {
            VStack(alignment: .leading, spacing: 0) {
                Text("Better swaps").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text("Some of this food is high in fat and low in protein. These give you more protein for the calories.")
                    .archivo(14).foregroundStyle(Color.quiet).padding(.top, 4)
                ForEach(foods.compactMap { food in food.entry.flatMap { entry in swaps.instead(of: food.food).map { (entry, $0) } } }, id: \.0.id) { entry, swap in
                    row("\(entry.food.name) to \(swap.name)", [("From", [entry.food]), ("To", [swap])], nil, "Swap") {
                        loading = true
                        Task {
                            defer { loading = false }
                            do { try await calories.change(entry, to: swap, on: date) } catch { say(error.localizedDescription) }
                        }
                    }
                    .accessibilityElement(children: .contain)
                }
                Text("High-protein meal ideas").archivo(16, weight: 700).foregroundStyle(Color.ink).padding(.top, 20).accessibilityAddTraits(.isHeader)
                ForEach(swaps.ideas, id: \.name) { idea in
                    row(idea.name, [("", idea.foods)], idea.foods.map(\.name).joined(separator: ", "), "Add to \(idea.meal.name.lowercased())") {
                        do { try calories.log(idea.foods, to: idea.meal, on: date) } catch { say(error.localizedDescription) }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
        }
    }

    private func row(_ name: String, _ parts: [(LocalizedStringKey, [Food])], _ what: String?, _ button: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: name).archivo(16).foregroundStyle(Color.ink)
            ForEach(parts.indices, id: \.self) { i in
                HStack(spacing: 12) {
                    if parts.count > 1 { Text(parts[i].0).frame(width: 40, alignment: .leading) }
                    Text("\(whole(parts[i].1.total(\.kcal))) kcal").archivo(13, weight: 600).foregroundStyle(Color.ink)
                    Text("\(grams(parts[i].1.total(\.proteinG))) g protein")
                    Text("\(grams(parts[i].1.total(\.fatG))) g fat")
                }
                .archivo(13).foregroundStyle(Color.quiet).accessibilityElement(children: .combine)
            }
            if let what { Text(verbatim: what).archivo(13).foregroundStyle(Color.quiet) }
            Button(button, action: action).buttonStyle(PillButton()).disabled(loading)
        }
        .padding(.top, 12).padding(.bottom, 16).frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .bottom) { Color.cardEdge.frame(height: 1) }
    }
}

// MARK: Water

// The day's water against the goal set in Account: a glass, a bottle or a typed amount to add, and − to take the
// last one added back off
private struct WaterCard: View {
    let date: String
    @Environment(Calories.self) private var calories
    @AppStorage("water") private var goal = Settings.usualWater
    @AppStorage("unit") private var weight = WeightUnit.kg
    @State private var last: Int?
    @State private var typing = false
    @State private var typed = ""
    @State private var message = ""
    @State private var taps = 0

    private static let most = 2000 // ml at once: a big bottle

    var body: some View {
        let unit = WaterUnit(weight), ml = calories.water(on: date), last = last ?? unit.amounts[0]
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Water").archivo(19, weight: 700).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text("\(ml.map { unit.from(ml: $0).formatted() } ?? "–") of \(unit.text(goal))").archivo(14).monospacedDigit().foregroundStyle(Color.quiet)
                    .contentTransition(.numericText(value: Double(ml ?? 0)))
            }
            Meter(part: Double(ml ?? 0) / Double(goal))
            HStack(spacing: 8) {
                ForEach(unit.amounts, id: \.self) { amount in
                    button("+\(unit.text(amount))", disabled: ml == nil) { add(amount) }
                }
                button("−\(unit.text(last))", disabled: (ml ?? 0) == 0) { add(-last) }.accessibilityLabel("Take off \(unit.text(last))")
            }
            .padding(.top, 8)
            Button("Add another amount") { typing = true }.buttonStyle(TextButton()).disabled(ml == nil)
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
        }
        .animation(.easeInOut(duration: 0.25), value: ml)
        .sensoryFeedback(.impact(weight: .light), trigger: taps)
        .task(id: date) {
            await untilConnected {
                do {
                    try await calories.loadWater(date)
                    message = ""
                    return true
                } catch {
                    if !Task.isCancelled { message = error.localizedDescription }
                    return isAnswer(error)
                }
            }
        }
        .sheet(isPresented: $typing) {
            let most = unit.from(ml: Self.most)
            AmountSheet(label: String(localized: "Other amount (\(unit.rawValue))"), typed: $typed, range: 1...Double(most), wrong: String(localized: "Must be 1 to \(unit.text(Self.most)).")) {
                add(unit.toMl(Int(typed) ?? 0))
                typed = ""
            }
        }
    }

    private func button(_ text: String, disabled: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(verbatim: text).archivo(15, weight: 600).foregroundStyle(Color.ink).lineLimit(1).minimumScaleFactor(0.6)
                .padding(.horizontal, 8).frame(maxWidth: .infinity, minHeight: 44)
                .overlay { Capsule().strokeBorder(Color.fieldEdge) }.contentShape(.capsule)
        }
        .buttonStyle(.plain).disabled(disabled).opacity(disabled ? 0.5 : 1)
    }

    private func add(_ ml: Int) {
        if ml > 0 { last = ml }
        message = ""
        taps += 1
        Task {
            do { try await calories.addWater(ml, on: date) } catch { message = error.localizedDescription }
        }
    }
}

// One number to type, in a sheet over the keyboard
private struct AmountSheet: View {
    let label: String
    @Binding var typed: String
    let range: ClosedRange<Double>
    let wrong: String
    let add: () -> Void
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            FormBox(label: label, value: typed, kind: .digits(4), check: Check(typed, range, wrong)) { typed = $0 }.focused($focused)
            Button("Add") { add(); dismiss() }.buttonStyle(MainButton()).disabled(!range.contains(Double(typed) ?? 0))
            Spacer(minLength: 0)
        }
        .padding(20).padding(.top, 12)
        .presentationDetents([.height(220)]).presentationDragIndicator(.visible).presentationBackground(Color.card)
        .onAppear { focused = true }
    }
}

// Water is stored in ml; members who weigh in lb see fl oz
enum WaterUnit: String {
    case ml, oz

    init(_ weight: WeightUnit) { self = weight == .lb ? .oz : .ml }

    func from(ml: Int) -> Int { self == .oz ? Int((Double(ml) / 29.5735).rounded()) : ml }
    func toMl(_ amount: Int) -> Int { self == .oz ? Int((Double(amount) * 29.5735).rounded()) : amount }
    var amounts: [Int] { self == .oz ? [237, 473] : [250, 500] } // a glass and a bottle
    func text(_ ml: Int) -> String { "\(from(ml: ml).formatted()) \(rawValue)" }
}
