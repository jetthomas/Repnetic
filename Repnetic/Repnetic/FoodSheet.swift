import SwiftUI

// Adds food to a meal (search for it, type it in, or tap one from before), or changes one already logged. With `onPick`
// it's for a recipe: what's added goes there, and isn't logged
struct FoodSheet: View {
    let meal: Meal
    let date: String
    var entry: FoodEntry?
    var onPick: (([Food]) -> Void)?
    let onLogged: () -> Void
    @Environment(Calories.self) private var calories
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @AppStorage("show-recipes") private var showsRecipes = false
    @AppStorage("show-ready-recipes") private var showsReady = true
    @State private var form: FoodForm
    @State private var searching = false // the name was typed since a food was picked
    @State private var found: (foods: [FoodLibrary.Item], total: Int) = ([], 0)
    @State private var keep = false // Save to My foods
    @State private var keptId = newId() // the same if it's sent again
    @State private var tried = false
    @State private var saving = false
    @State private var scanning = false
    @State private var locked = false // the scanner, for a member without Plus
    @State private var message = ""
    @FocusState private var onGrams: Bool

    init(meal: Meal, date: String, entry: FoodEntry? = nil, onPick: (([Food]) -> Void)? = nil, onLogged: @escaping () -> Void) {
        (self.meal, self.date, self.entry, self.onPick, self.onLogged) = (meal, date, entry, onPick, onLogged)
        _form = State(initialValue: FoodForm(entry?.food))
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(onPick != nil ? "Add ingredient" : entry == nil ? "Add food to \(meal.name)" : "Edit food")
                    .archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                search
                if !form.grams.isEmpty || form.per100 != nil {
                    FormBox(label: String(localized: "Grams eaten"), value: form.grams, kind: .digits(3)) { form.type(grams: $0) }.focused($onGrams)
                }
                if entry == nil { servings }
                box(.kcal, String(localized: "Calories"), .digits(6))
                // Side by side, or under each other in the largest text sizes
                (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 16)) : AnyLayout(HStackLayout(alignment: .top, spacing: 12))) {
                    box(.protein, String(localized: "Protein (g)"), .decimal)
                    box(.carbs, String(localized: "Carbs (g)"), .decimal)
                    box(.fat, String(localized: "Fat (g)"), .decimal)
                }
                if entry == nil {
                    Toggle(isOn: $keep) { Text("Save to My foods").archivo(16).foregroundStyle(Color.ink) }.tint(Color.plateRed).frame(minHeight: 44)
                    if listsRecipes { recipes }
                    mine
                    recent
                }
            }
            .padding(20).padding(.top, 12).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { foot }
        .background(Color.card)
        .presentationDragIndicator(.visible).presentationBackground(Color.card)
        .interactiveDismissDisabled(saving)
        .task { if entry == nil { await calories.loadShortcuts(meal) } }
        .task { if listsRecipes { try? await calories.loadRecipes() } }
        .task(id: searching ? form.name : "") { await find() }
        .fullScreenCover(isPresented: $scanning) {
            Scanner { food in
                scanning = false
                guard let food else { return }
                pick(food, grams: 100)
                onGrams = true // what they change next
            }
        }
    }

    // MARK: The form

    @ViewBuilder private var search: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .bottom, spacing: 8) {
                FormBox(
                    label: String(localized: "Food"), value: form.name, prompt: entry == nil ? String(localized: "Search foods") : "",
                    check: Check(error: form.nameError), tried: tried
                ) {
                    form.name = $0
                    searching = true
                }
                let plus = session.account?.plus == true
                Button { if plus { scanning = true } else { locked = true } } label: {
                    Image(systemName: "barcode.viewfinder").font(.system(size: 20)).foregroundStyle(plus ? Color.ink : .quiet).frame(width: 48, height: 48)
                        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(Color.fieldEdge) }
                        .overlay(alignment: .bottomTrailing) {
                            if !plus {
                                Image(systemName: "lock.fill").font(.system(size: 10)).foregroundStyle(Color.quiet).padding(3)
                                    .background(Color.card, in: .circle).offset(x: 5, y: 5)
                            }
                        }
                        .contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel("Scan a barcode").accessibilityHint(plus ? "" : "Part of Repnetic Plus")
                .sheet(isPresented: $locked) { ScanLocked() }
            }
            if searching, found.total > 0 {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(found.foods, id: \.name) { item in
                        Button { pick(item.food, grams: item.grams) } label: {
                            foodRow(item.name, String(localized: "\(whole(item.food.forGrams(item.grams).kcal)) kcal in \(item.grams) g"))
                        }
                        .buttonStyle(.plain)
                        if item != found.foods.last { Color.cardEdge.frame(height: 1).padding(.leading, 16) }
                    }
                    if found.total > found.foods.count {
                        Color.cardEdge.frame(height: 1)
                        Text("Showing \(found.foods.count) of \(found.total.formatted()). Keep typing to narrow it down.")
                            .archivo(13).foregroundStyle(Color.quiet).padding(.horizontal, 16).padding(.vertical, 12)
                    }
                }
                .group()
            } else if searching, calories.library != nil, form.per100 == nil, trimmed.count > 1 {
                VStack(alignment: .leading, spacing: 4) {
                    Text("No “\(trimmed)” found").archivo(16, weight: 600).foregroundStyle(Color.ink)
                    Text(entry == nil ? "Type its calories in below, and turn on Save to My foods to have it next time." : "Type its calories in below.")
                        .archivo(13).foregroundStyle(Color.quiet)
                }
                .padding(16).frame(maxWidth: .infinity, alignment: .leading).group()
            }
        }
        .animation(.easeOut(duration: 0.2), value: found.total == 0)
    }

    private var trimmed: String { form.name.trimmingCharacters(in: .whitespaces) }

    // Off the main thread, so a fast typist never waits for it. Without the "(118 g)" a food picked before put on the end
    private func find() async {
        guard searching, let library = calories.library else { return found = ([], 0) }
        let text = form.name.withoutGrams
        let hits = await Task.detached(priority: .userInitiated) { library.search(text) }.value
        if !Task.isCancelled { found = hits }
    }

    // The keyboard goes down, so Add is in reach
    private func pick(_ food: Food, grams: Int) {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        searching = false
        form.pick(food, grams: grams)
    }

    private func box(_ box: FoodForm.Box, _ label: String, _ kind: FormBox.Kind) -> some View {
        FormBox(label: label, value: form.boxes[box] ?? "", kind: kind, check: form.check(box), tried: tried) { form.type($0, in: box) }
    }

    private var servings: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 4) {
                Text("Servings").archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
                Spacer()
                step("minus", "One fewer serving", by: -1).disabled(form.servings == 1).opacity(form.servings == 1 ? 0.35 : 1)
                Text(verbatim: "\(form.servings)").archivo(20, weight: 600, width: 75).monospacedDigit().foregroundStyle(Color.ink).frame(minWidth: 40)
                    .contentTransition(.numericText(value: Double(form.servings))).accessibilityLabel("Servings \(form.servings)")
                step("plus", "One more serving", by: 1).disabled(form.servings == FoodForm.mostServings).opacity(form.servings == FoodForm.mostServings ? 0.35 : 1)
            }
            if form.servings > 1 {
                Text("The numbers below are for \(form.servings) servings. A food tapped further down counts as \(form.servings) too.")
                    .archivo(13).foregroundStyle(Color.quiet)
            }
        }
        .sensoryFeedback(.selection, trigger: form.servings)
    }

    private func step(_ icon: String, _ label: LocalizedStringKey, by n: Int) -> some View {
        Button { withAnimation(.easeOut(duration: 0.2)) { form.step(to: form.servings + n) } } label: {
            Image(systemName: icon).font(.system(size: 16, weight: .medium)).foregroundStyle(Color.ink).frame(width: 44, height: 44)
                .overlay { Circle().strokeBorder(Color.fieldEdge) }.contentShape(.circle)
        }
        .buttonStyle(.plain).accessibilityLabel(label)
    }

    // Always in reach, over the keyboard too
    private var foot: some View {
        VStack(spacing: 8) {
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong).frame(maxWidth: .infinity, alignment: .leading) }
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                Button(saving ? "Saving…" : entry != nil ? "Save" : form.servings > 1 ? "Add \(form.servings)" : "Add", action: send)
                    .buttonStyle(MainButton()).disabled(saving)
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 12).frame(maxWidth: 672).frame(maxWidth: .infinity)
        .background(Color.card).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
    }

    private func send() {
        tried = true
        message = ""
        guard form.isRight else { return }
        saving = true
        Task {
            defer { saving = false }
            do {
                if let entry {
                    try await calories.change(entry, to: form.food, on: date)
                } else {
                    if keep { try await calories.saveMeal([form.single], id: keptId) }
                    if let onPick { onPick([form.food]) } else { try calories.log([form.food], to: meal, on: date) }
                }
                onLogged()
                dismiss()
            } catch {
                message = error.localizedDescription
            }
        }
    }

    // MARK: Foods from before, each times Servings

    private func add(_ foods: [Food]) {
        do {
            let all = foods.map { $0.servings(form.servings) }
            if let onPick { onPick(all) } else { try calories.log(all, to: meal, on: date) }
            onLogged()
            dismiss()
        } catch {
            message = error.localizedDescription
        }
    }

    private func kcalFor(_ kcal: Double) -> String {
        form.servings > 1 ? String(localized: "\(whole(kcal * Double(form.servings))) kcal for \(form.servings)") : String(localized: "\(whole(kcal)) kcal")
    }

    private func macros(_ food: Food) -> String {
        String(localized: "P\u{a0}\(grams(food.proteinG))g   C\u{a0}\(grams(food.carbsG))g   F\u{a0}\(grams(food.fatG))g")
    }

    // A serving at a time: the member's own, then the ready-made ones for this meal
    private var listsRecipes: Bool { entry == nil && onPick == nil && showsRecipes && session.account?.plus == true }

    @ViewBuilder private var recipes: some View {
        let list = (calories.recipes ?? []) + (showsReady ? calories.readyRecipes.filter { $0.meal == meal } : [])
        if !list.isEmpty {
            title("Recipes")
            VStack(spacing: 0) {
                ForEach(list.indices, id: \.self) { i in
                    let serving = list[i].serving()
                    if i > 0 { Color.cardEdge.frame(height: 1).padding(.leading, 16) }
                    HStack(spacing: 4) {
                        foodRow(list[i].name, "\(kcalFor(serving.kcal))   \(macros(serving.servings(form.servings)))")
                        Button("Add") { add([serving]) }.buttonStyle(TextButton()).padding(.horizontal, 12).accessibilityLabel("Add a serving of \(list[i].name)")
                    }
                }
            }
            .group()
        }
    }

    @ViewBuilder private var mine: some View {
        if !calories.savedMeals.isEmpty {
            title("My foods")
            VStack(spacing: 0) {
                ForEach(calories.savedMeals) { meal in
                    let kcal = kcalFor(meal.foods.total(\.kcal))
                    HStack(spacing: 4) {
                        foodRow(meal.name, meal.foods.count == 1 ? kcal : String(localized: "\(kcal) in \(meal.foods.count) foods"))
                        Button("Add") { add(meal.foods) }.buttonStyle(TextButton()).padding(.horizontal, 8).accessibilityLabel("Add \(meal.name)")
                        Button {
                            Task { do { try await calories.removeSaved(meal) } catch { message = error.localizedDescription } }
                        } label: {
                            Image(systemName: "xmark").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                        }
                        .buttonStyle(.plain).padding(.trailing, 4).accessibilityLabel("Remove \(meal.name) from My foods")
                    }
                    if meal.id != calories.savedMeals.last?.id { Color.cardEdge.frame(height: 1).padding(.leading, 16) }
                }
            }
            .group()
        }
    }

    @ViewBuilder private var recent: some View {
        if let foods = calories.recent[meal], !foods.isEmpty {
            title("Recent")
            VStack(spacing: 0) {
                ForEach(foods.indices, id: \.self) { i in
                    Button { add([foods[i]]) } label: { foodRow(foods[i].name, kcalFor(foods[i].kcal)) }.buttonStyle(.plain)
                    if i + 1 < foods.count { Color.cardEdge.frame(height: 1).padding(.leading, 16) }
                }
            }
            .group()
        }
    }

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(16, weight: 700).foregroundStyle(Color.ink).padding(.top, 8).accessibilityAddTraits(.isHeader)
    }

    private func foodRow(_ name: String, _ sub: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name).archivo(16).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
            Text(verbatim: sub).archivo(13).foregroundStyle(Color.quiet)
        }
        .padding(.horizontal, 16).padding(.vertical, 8).frame(maxWidth: .infinity, minHeight: 56, alignment: .leading).contentShape(.rect)
    }
}

private struct ScanLocked: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                SheetTitle(text: String(localized: "Scan a barcode"))
                PlusNote(feature: String(localized: "Scanning a food's barcode to fill it in"))
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
    }
}

extension View {
    // Rows in one box, inside a card or a sheet
    func group() -> some View {
        background(Color.inset, in: .rect(cornerRadius: 12))
            .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Color.cardEdge).allowsHitTesting(false) }
    }
}
