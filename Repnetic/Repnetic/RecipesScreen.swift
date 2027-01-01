import SwiftUI

// The member's own recipes and high-protein ready-made ones, each logged a serving at a time as one food (Plus)
struct RecipesScreen: View {
    private enum Open: Identifiable {
        case recipe(Recipe), edit(Recipe?) // nil: a new one
        var id: String {
            switch self {
            case .recipe(let r): "recipe-\(r.id ?? 0)-\(r.name)"
            case .edit(let r): "edit-\(r?.id ?? 0)-\(r?.name ?? "")"
            }
        }
    }

    @Environment(Calories.self) private var calories
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @AppStorage("show-ready-recipes") private var showsReady = true
    @State private var open: Open?
    @State private var note = ""
    @State private var message = ""
    @State private var logged = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 0) {
                    Button("Back to Calories") { dismiss() }.buttonStyle(TextButton(quiet: true)).padding(.top, -12)
                    Text("Recipes").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    if !note.isEmpty { Text(verbatim: note).archivo(15).foregroundStyle(Color.ink).padding(.top, 10) }
                }
                if workouts.plus { mine }
                ready
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .task { await load() }
        .refreshable { await load() }
        .sensoryFeedback(.success, trigger: logged)
        .sheet(item: $open) { sheet in
            switch sheet {
            case .recipe(let recipe):
                RecipeSheet(recipe: recipe) { say in
                    logged += 1
                    self.say(say)
                } edit: { open = .edit(recipe) }
            case .edit(let recipe): RecipeEditor(recipe: recipe, done: say, delete: delete)
            }
        }
    }

    private func load() async {
        guard workouts.plus else { return }
        do {
            try await calories.loadRecipes()
            message = ""
        } catch {
            if !Task.isCancelled { message = error.localizedDescription }
        }
    }

    private func say(_ text: String) {
        note = text
        AccessibilityNotification.Announcement(text).post()
    }

    // Gone at once, and back if it couldn't be
    private func delete(_ recipe: Recipe) {
        message = ""
        say(String(localized: "\(recipe.name) deleted."))
        Task {
            do { try await calories.remove(recipe) } catch { (note, message) = ("", error.localizedDescription) }
        }
    }

    private var mine: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("My recipes").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text("Your own, or a ready-made one changed to suit you.").archivo(14).foregroundStyle(Color.quiet)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button("New recipe") { (note, open) = ("", .edit(nil)) }.buttonStyle(PillButton())
            }
            .padding(.bottom, 14)
            if !message.isEmpty { line { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) } }
            if let recipes = calories.recipes {
                ForEach(recipes, id: \.id) { row($0) }
                if recipes.isEmpty, message.isEmpty { line { Text("None yet. Make one, or open a ready-made one below and copy it to change.").archivo(14).foregroundStyle(Color.quiet) } }
            } else if message.isEmpty {
                waiting([150, 190])
            }
        }
        .padding(EdgeInsets(top: 20, leading: 20, bottom: 8, trailing: 20)).hero()
    }

    private var ready: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                Text("High-protein recipes").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
                if workouts.plus {
                    Text("Show").archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
                    Toggle("Show the high-protein recipes", isOn: $showsReady).labelsHidden().tint(Color.plateRed)
                }
            }
            if !workouts.plus {
                PlusNote(feature: String(localized: "Recipes"))
            } else if !showsReady {
                Text("Hidden here and in Add food. The switch brings them back.").archivo(14).foregroundStyle(Color.quiet)
            } else {
                Text("Each gets at least 30% of its calories from protein. Open one for the method, then log what you ate.").archivo(14).foregroundStyle(Color.quiet)
                if calories.readyRecipes.isEmpty { waiting([130, 210, 170, 150]) }
                ForEach(Meal.allCases, id: \.self) { meal in
                    let list = calories.readyRecipes.filter { $0.meal == meal }
                    if !list.isEmpty {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(verbatim: meal.name).archivo(16, weight: 700).foregroundStyle(Color.ink).padding(.bottom, 6).accessibilityAddTraits(.isHeader)
                            ForEach(list, id: \.name) { row($0) }
                        }
                        .padding(.top, 14)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    private func row(_ recipe: Recipe) -> some View {
        Button { (note, open) = ("", .recipe(recipe)) } label: {
            HStack(spacing: 16) {
                Text(verbatim: recipe.name).archivo(16).foregroundStyle(Color.ink).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                Text("\(whole(recipe.serving().kcal)) kcal").archivo(15).monospacedDigit().foregroundStyle(Color.quiet).fixedSize()
            }
            .padding(.vertical, 10).frame(minHeight: 56).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }.contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    private func line(@ViewBuilder _ content: () -> some View) -> some View {
        content().padding(.top, 14).padding(.bottom, 12).frame(maxWidth: .infinity, alignment: .leading).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
    }

    private func waiting(_ widths: [CGFloat]) -> some View {
        VStack(spacing: 0) {
            ForEach(widths, id: \.self) { width in
                HStack { Grey(width: width, height: 16); Spacer(); Grey(width: 58, height: 16) }.frame(minHeight: 56).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
            }
        }
        .accessibilityElement().accessibilityLabel("Loading")
    }
}

// What goes in one and how to make it, and how much of it was eaten
private struct RecipeSheet: View {
    let recipe: Recipe
    let logged: (String) -> Void
    let edit: () -> Void
    @Environment(Calories.self) private var calories
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var meal: Meal
    @State private var eaten = "1"
    @State private var message = ""

    init(recipe: Recipe, logged: @escaping (String) -> Void, edit: @escaping () -> Void) {
        (self.recipe, self.logged, self.edit) = (recipe, logged, edit)
        _meal = State(initialValue: recipe.meal ?? .now()) // the member's own have none
    }

    var body: some View {
        let check = recipe.check(eaten: eaten)
        TallSheet {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: recipe.name).archivo(28, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text(recipe.servings == 1 ? "Makes 1 serving. A serving:" : "Makes \(recipe.servings) servings. A serving:").archivo(14).foregroundStyle(Color.quiet)
            }
            MacroFacts(foods: [recipe.serving()], rounded: true)
            VStack(alignment: .leading, spacing: 8) {
                Text("Ingredients").archivo(16, weight: 700).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                VStack(spacing: 0) {
                    ForEach(recipe.foods.indices, id: \.self) { i in
                        let name = recipe.foods[i].name, bare = name.withoutGrams
                        if i > 0 { Color.cardEdge.frame(height: 1).padding(.leading, 16) }
                        HStack(spacing: 16) {
                            Text(verbatim: bare).archivo(16).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
                            Text(verbatim: name == bare ? "" : String(name.dropFirst(bare.count + 2).dropLast())).archivo(15).monospacedDigit().foregroundStyle(Color.quiet)
                        }
                        .padding(.horizontal, 16).padding(.vertical, 6).frame(minHeight: 46).accessibilityElement(children: .combine)
                    }
                }
                .group()
            }
            if !recipe.steps.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Method").archivo(16, weight: 700).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    ForEach(recipe.steps.indices, id: \.self) { i in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text(verbatim: String(i + 1)).archivo(15, weight: 700).frame(minWidth: 16, alignment: .leading)
                            Text(verbatim: recipe.steps[i]).archivo(15)
                        }
                        .foregroundStyle(Color.ink).accessibilityElement(children: .combine)
                    }
                }
            }
        } foot: {
            (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 12)) : AnyLayout(HStackLayout(alignment: .fieldBox, spacing: 12))) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Meal").archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
                    PickButton(label: String(localized: "Meal"), options: Meal.allCases.map { ($0, $0.name) }, picked: meal, boxed: true) { meal = $0 }.alignmentGuide(.fieldBox) { $0[VerticalAlignment.center] }
                }
                // Up to 2 places, so the food's name ("… (1.25 servings)") stays inside the API's 100
                FormBox(label: String(localized: "Servings eaten"), value: eaten, kind: .places(2), check: check) { eaten = $0 }
            }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                Button(recipe.id == nil ? "Copy and edit" : "Edit", action: edit).buttonStyle(MainButton(outline: true))
                Button("Log to today", action: log).buttonStyle(MainButton()).disabled(check.error != nil)
            }
            .padding(.top, 4)
        }
    }

    private func log() {
        guard let n = Double(eaten) else { return }
        let food = recipe.serving(n)
        do {
            try calories.log([food], to: meal, on: Day.today)
            logged(String(localized: "\(food.name) logged to \(meal.name.lowercased()) today."))
            dismiss()
        } catch {
            message = error.localizedDescription
        }
    }
}

// Makes a recipe, changes one of the member's own, or copies a ready-made one to change
private struct RecipeEditor: View {
    let recipe: Recipe?
    let done: (String) -> Void
    let delete: (Recipe) -> Void
    @Environment(Calories.self) private var calories
    @Environment(\.dismiss) private var dismiss
    @State private var draft: NewRecipe
    @State private var began: NewRecipe
    @State private var tried = false
    @State private var picking = false
    @State private var asking = false
    @State private var saving = false
    @State private var message = ""

    init(recipe: Recipe?, done: @escaping (String) -> Void, delete: @escaping (Recipe) -> Void) {
        (self.recipe, self.done, self.delete) = (recipe, done, delete)
        let draft = NewRecipe(recipe)
        (_draft, _began) = (State(initialValue: draft), State(initialValue: draft))
    }

    private var isMine: Bool { recipe?.id != nil }

    var body: some View {
        TallSheet {
            SheetTitle(text: isMine ? String(localized: "Edit recipe") : String(localized: "New recipe"))
            // 80, so a logged serving's " (1.5 servings)" still fits a food's 100
            FormBox(label: String(localized: "Name"), value: draft.name, kind: .text(80), prompt: String(localized: "Chicken pasta"), check: Check(error: draft.nameError), tried: tried) { draft.name = $0 }
            FormBox(label: String(localized: "Servings it makes"), value: draft.servings, kind: .digits(2), check: draft.servingsCheck, tried: tried) { draft.servings = $0 }
            VStack(alignment: .leading, spacing: 10) {
                Text("Ingredients").archivo(16, weight: 700).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                if !draft.foods.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(draft.foods.indices, id: \.self) { i in
                            if i > 0 { Color.cardEdge.frame(height: 1).padding(.leading, 16) }
                            HStack(spacing: 8) {
                                Text(verbatim: draft.foods[i].name).archivo(16).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
                                Text("\(whole(draft.foods[i].kcal)) kcal").archivo(15).monospacedDigit().foregroundStyle(Color.quiet).fixedSize()
                                Button { draft.foods.remove(at: i) } label: {
                                    Image(systemName: "xmark").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                                }
                                .buttonStyle(.plain).accessibilityLabel("Remove \(draft.foods[i].name)")
                            }
                            .padding(EdgeInsets(top: 4, leading: 16, bottom: 4, trailing: 4))
                        }
                    }
                    .group()
                } else if tried {
                    Text("Add at least one ingredient.").archivo(13).foregroundStyle(Color.wrong)
                }
                Button("Add ingredient") { picking = true }.buttonStyle(MainButton(outline: true))
            }
            if !draft.foods.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Text("A serving").archivo(14, weight: 500).foregroundStyle(Color.quiet)
                    MacroFacts(foods: [draft.serving], rounded: true)
                }
            }
            labelled("Method") { MethodBox(text: $draft.method) }
            if isMine { Button { asking = true } label: { Text("Delete recipe").foregroundStyle(Color.wrong) }.buttonStyle(TextButton()).disabled(saving) }
        } foot: {
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                Button(saving ? "Saving…" : isMine ? "Save changes" : "Save recipe", action: save).buttonStyle(MainButton())
            }
            .disabled(saving)
        }
        .interactiveDismissDisabled(saving || draft != began) // a swipe down would lose what's typed
        .sheet(isPresented: $picking) { FoodSheet(meal: .now(), date: Day.today, onPick: { draft.foods += $0 }) {} }
        .confirm("Delete \(recipe?.name ?? "")?", isPresented: $asking, message: "It goes from My recipes. Servings you've logged stay in your food log.", yes: "Delete") {
            guard let recipe else { return }
            delete(recipe)
            dismiss()
        }
    }

    private func save() {
        (tried, message) = (true, "")
        guard draft.isRight else { return }
        saving = true
        Task {
            defer { saving = false }
            do {
                try await calories.saveRecipe(draft, id: recipe?.id)
                done(isMine ? String(localized: "Recipe saved.") : String(localized: "Saved to My recipes."))
                dismiss()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

private struct MethodBox: View {
    @Binding var text: String
    @FocusState private var focused: Bool

    var body: some View {
        TextField("Method", text: $text, prompt: Text("A step a line").foregroundStyle(Color.quiet), axis: .vertical).focused($focused).lineLimit(6...)
            .archivo(16).foregroundStyle(Color.ink).padding(12).box(wrong: false, focused: focused).contentShape(.rect).onTapGesture { focused = true }
            .onChange(of: text) { if text.count > 2000 { text = String(text.prefix(2000)) } }
    }
}
