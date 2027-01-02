import SwiftUI

// One client, for their PT: what they logged, to look at, and their routines and targets, to change
struct ClientPage: View {
    private enum Part: CaseIterable {
        case overview, routines, targets
        var name: String {
            switch self {
            case .overview: String(localized: "Overview")
            case .routines: String(localized: "Routines")
            case .targets: String(localized: "Targets")
            }
        }
    }

    let id: Int // the link's
    @Environment(Coaching.self) private var coaching
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var part = Part.overview
    @State private var chatting: ChatWith?

    var body: some View {
        let file = coaching.file(id), client = coaching.clients?.first { $0.id == id && $0.isActive }
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Button("Back to clients") { dismiss() }.buttonStyle(TextButton(quiet: true)).padding(.top, -12).padding(.bottom, -12)
                if let client, !file.gone {
                    head(client)
                    Segmented(options: Part.allCases.map { ($0, $0.name) }, picked: part) { part = $0 }
                    switch part {
                    case .overview: ClientOverview(id: id, file: file, first: firstName(client.name ?? ""))
                    case .routines: ClientRoutines(file: file, first: firstName(client.name ?? ""))
                    case .targets: ClientTargets(file: file, first: firstName(client.name ?? ""))
                    }
                } else {
                    Text("Client not found").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text("They ended coaching or closed their account, so you can’t see them any more.").archivo(16).foregroundStyle(Color.ink)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
                }
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively).background(Color.page)
        .onChange(of: file.gone) { Task { try? await coaching.loadClients() } }
        .sheet(item: $chatting, onDismiss: { Task { try? await coaching.loadClients() } }) { ChatSheet(with: $0) }
    }

    private func head(_ client: Client) -> some View {
        let new = coaching.unread(in: id)
        return (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(alignment: .bottom, spacing: 12))) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Your client since \(shortDay(client.since))").archivo(14).foregroundStyle(Color.quiet)
                Text(verbatim: client.name ?? "").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button { chatting = ChatWith(id: id, name: client.name ?? "") } label: {
                HStack(spacing: 8) {
                    Text("Messages")
                    CountBadge(count: new)
                }
            }
            .buttonStyle(PillButton()).accessibilityLabel("Messages").accessibilityValue(new > 0 ? "\(CountBadge.text(new)) new" : "")
        }
    }
}

// A card of something loaded: its title, and what stands in for it until it's here or when it can't be
private struct LoadedCard<Content: View>: View {
    let title: LocalizedStringKey
    var hero = false
    let ready: Bool
    let load: () async throws -> Void
    var button: (LocalizedStringKey, () -> Void)? // at the end of its title
    @ViewBuilder let content: Content
    @State private var failed = ""

    var body: some View {
        let card = VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Text(title).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
                if let button { Button(button.0, action: button.1).buttonStyle(PillButton()).disabled(!ready) }
            }
            if ready { content } else if failed.isEmpty {
                VStack(spacing: 12) { ForEach(0..<4, id: \.self) { _ in Grey(height: 20) } }.accessibilityElement().accessibilityLabel("Loading")
            } else {
                LoadFailed(what: LocalizedStringKey(failed), retry: run)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20)
        Group { if hero { card.hero() } else { card.panel() } }.task { await run() }
    }

    private func run() async {
        failed = ""
        do { try await load() } catch { if !Task.isCancelled { failed = error.localizedDescription } }
    }
}

// MARK: What they logged

private struct ClientOverview: View {
    let id: Int
    let file: ClientFile
    let first: String
    @State private var all = false // every workout loaded, not only the latest 3
    @State private var loadingOlder = false
    @State private var message = ""

    var body: some View {
        LoadedCard(title: "Workouts", hero: true, ready: file.workouts != nil, load: file.loadWorkouts) { workouts(file.workouts ?? []) }
        ClientFood(file: file)
        LoadedCard(title: "Weight", ready: file.weights != nil, load: file.loadWeights) {
            if let weights = file.weights, weights.count > 1 {
                WeightTrend(weights: weights, goalKg: nil, unit: Settings.unit)
            } else {
                Text("Needs two weigh-ins to show a trend.").archivo(14).foregroundStyle(Color.quiet)
            }
        }
    }

    @ViewBuilder private func workouts(_ list: [PastWorkout]) -> some View {
        if list.isEmpty {
            Text("\(first) hasn’t logged a workout yet.").archivo(14).foregroundStyle(Color.quiet)
        } else {
            Text("Last 7 days").archivo(14).foregroundStyle(Color.quiet).padding(.top, -8)
            Figures(list: Week.figures(list))
            VStack(spacing: 0) {
                ForEach(all ? list : Array(list.prefix(3))) { w in NavigationLink(value: AppPage.clientWorkout(client: id, id: w.id)) { PastWords(workout: w) }.buttonStyle(.plain) }
            }
            .padding(.bottom, list.count > 3 ? 0 : -8)
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if all, file.hasMore { Button("Show older workouts", action: older).buttonStyle(MainButton(outline: true)).disabled(loadingOlder) }
            if list.count > 3 { Button(all ? "Show fewer" : "Show all workouts") { withAnimation(.move) { all.toggle() } }.buttonStyle(MainButton(outline: true)) }
        }
    }

    private func older() {
        (loadingOlder, message) = (true, "")
        Task {
            do { try await file.loadOlder() } catch { message = error.localizedDescription }
            loadingOlder = false
        }
    }
}

private struct ClientFood: View {
    let file: ClientFile
    @Environment(\.scenePhase) private var scenePhase
    @State private var today = Day.today
    @State private var picked: String? // nil: today, whatever day that becomes
    @State private var open = false // the foods themselves show
    @State private var failed = ""

    var body: some View {
        let day = picked ?? today, entries = file.foods[day]
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Food").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text(verbatim: day == today ? String(localized: "Today") : weekday(Day.date(day) ?? .now)).archivo(14).foregroundStyle(Color.quiet)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button("Prev") { picked = Day.add(-1, to: day) }.buttonStyle(PillButton()).accessibilityLabel("Prev, previous day")
                Button("Next") { picked = Day.add(1, to: day) == today ? nil : Day.add(1, to: day) }.buttonStyle(PillButton()).accessibilityLabel("Next day").disabled(day == today)
            }
            if let entries, let targets = file.targets {
                if entries.isEmpty {
                    Text("Nothing logged on this day.").archivo(14).foregroundStyle(Color.quiet)
                } else {
                    // No target when it's an estimate from their own answers: those are private
                    KcalNumbers(foods: entries.map(\.food), target: targets.flatMap { Targets($0) })
                    Button(open ? "Hide what they ate" : "Show what they ate") { withAnimation(.move) { open.toggle() } }.buttonStyle(MainButton(outline: true))
                    if open { ForEach(Meal.allCases, id: \.self) { m in meal(m, entries.filter { $0.meal == m }.map(\.food)) } }
                }
            } else if failed.isEmpty {
                VStack(spacing: 12) { ForEach(0..<4, id: \.self) { _ in Grey(height: 20) } }.accessibilityElement().accessibilityLabel("Loading")
            } else {
                LoadFailed(what: LocalizedStringKey(failed)) { await load(day) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
        .onChange(of: scenePhase) { today = Day.today }
        .task(id: day) { await load(day) }
    }

    private func load(_ day: String) async {
        failed = ""
        do {
            async let food: Void = file.loadFood(day)
            try await file.loadTargets()
            try await food
        } catch {
            if !Task.isCancelled { failed = error.localizedDescription }
        }
    }

    @ViewBuilder private func meal(_ meal: Meal, _ foods: [Food]) -> some View {
        if !foods.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: meal.name).archivo(16, weight: 600).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text("\(whole(foods.total(\.kcal))) kcal").archivo(13).foregroundStyle(Color.quiet)
                ForEach(foods.indices, id: \.self) { i in
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(verbatim: foods[i].name).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
                        Text(verbatim: whole(foods[i].kcal)).monospacedDigit().foregroundStyle(Color.quiet)
                    }
                    .archivo(15).padding(.vertical, 6).accessibilityElement(children: .combine)
                }
            }
            .padding(.top, 12).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
        }
    }
}

// One of their workouts, only to look at
struct ClientWorkout: View {
    let client, id: Int
    @Environment(Coaching.self) private var coaching
    @Environment(\.dismiss) private var dismiss
    @State private var workout: WorkoutDetail?
    @State private var failed = ""

    var body: some View {
        let file = coaching.file(client)
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Button("Back to \(firstName(coaching.clients?.first { $0.id == client }?.name ?? ""))") { dismiss() }.buttonStyle(TextButton(quiet: true)).padding(.top, -12).padding(.bottom, -12)
                if let workout {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(workout.date, format: .dateTime.weekday(.wide).day().month(.wide)).archivo(14).foregroundStyle(Color.quiet)
                        Text(verbatim: workout.name).archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    }
                    Figures(list: workout.figures(Settings.unit))
                    if let notes = workout.notes, !notes.isEmpty { Text(verbatim: notes).archivo(15).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading).padding(20).panel() }
                    ForEach(workout.exercises.indices, id: \.self) { i in exercise(workout.exercises[i], isLast: i + 1 == workout.exercises.count) }
                } else if failed.isEmpty {
                    VStack(alignment: .leading, spacing: 16) {
                        Grey(width: 180, height: 32)
                        Grey(height: 48)
                        Grey(height: 160, radius: 16)
                    }
                    .accessibilityElement().accessibilityLabel("Loading")
                } else {
                    LoadFailed(what: LocalizedStringKey(failed)) { await load(file) }
                }
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .task { await load(file) }
        .onChange(of: file.gone) { dismiss() } // the client's page says so
    }

    private func load(_ file: ClientFile) async {
        failed = ""
        do { workout = try await file.workout(id) } catch { if !Task.isCancelled { failed = error.localizedDescription } }
    }

    private func exercise(_ exercise: WorkoutDetail.Exercise, isLast: Bool) -> some View {
        // Warm-ups and the like by their letter, the rest counted
        let marks = exercise.sets.indices.map { i in exercise.sets[i].type?.letter ?? String(exercise.sets[...i].filter { $0.type == nil }.count) }
        return VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 8) {
                Text(verbatim: exercise.name).archivo(20, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                VStack(spacing: 0) {
                    ForEach(exercise.sets.indices, id: \.self) { j in
                        PastSet(mark: marks[j], room: 32, set: exercise.sets[j], unit: Settings.unit).frame(maxWidth: .infinity, minHeight: 40, alignment: .leading)
                            .overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
                    }
                }
                if let notes = exercise.notes, !notes.isEmpty { Text(verbatim: notes).archivo(14).foregroundStyle(Color.quiet) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
            if exercise.supersetWithNext, !isLast { Text("Superset with the one below").archivo(13, weight: 600).foregroundStyle(Color.ink).padding(.horizontal, 20) }
        }
    }
}

// MARK: Their routines

private struct ClientRoutines: View {
    private struct Editing: Identifiable { let routine: Routine?; var id: Int { routine?.id ?? 0 } }

    let file: ClientFile
    let first: String
    @State private var editing: Editing?
    @State private var saved = false

    var body: some View {
        LoadedCard(title: "Routines", hero: true, ready: file.routines != nil, load: file.loadRoutines, button: ("New routine", { edit(nil) })) {
            Text("\(first) starts these from the Workout tab.").archivo(14).foregroundStyle(Color.quiet).padding(.top, -8)
            if saved { Text("Saved. \(first) has it now.").archivo(14, weight: 500).foregroundStyle(Color.right) }
            if file.routines?.isEmpty == true { Text("None yet. Make \(first) a first one.").archivo(14).foregroundStyle(Color.quiet) }
            VStack(spacing: 0) {
                ForEach(file.routines ?? []) { routine in
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: routine.name).archivo(16, weight: 600).foregroundStyle(Color.ink)
                            Text(verbatim: routine.exercises.map(\.name).joined(separator: ", ")).archivo(13).foregroundStyle(Color.quiet)
                            if routine.fromPt { Text("From you").archivo(13).foregroundStyle(Color.quiet) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                        Button("Edit") { edit(routine) }.buttonStyle(PillButton()).accessibilityLabel("Edit \(routine.name)")
                    }
                    .padding(.vertical, 10).frame(minHeight: 72).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
                }
            }
            .padding(.bottom, -8)
        }
        .sheet(item: $editing) { now in
            RoutineEditor(routine: now.routine, client: .init(
                first: first,
                save: { routine, id in
                    try await file.save(routine, id: id)
                    saved = true
                }, delete: file.deleteRoutine))
        }
    }

    private func edit(_ routine: Routine?) { (saved, editing) = (false, Editing(routine: routine)) }
}

// MARK: Their calorie target

// The API never sends their own answers (age, height, activity), so an estimate made from them can't show here
private struct ClientTargets: View {
    let file: ClientFile
    let first: String
    @State private var answers: TargetAnswers? // filled once it has loaded: one from an old answer could undo what they changed since

    var body: some View {
        LoadedCard(title: "Calorie targets", hero: true, ready: answers != nil, load: {
            async let weights: Void? = try? file.loadWeights()
            try await file.loadTargets()
            _ = await weights
            answers = TargetAnswers(file.targets ?? nil)
        }) {
            if let answers { TargetBoxes(file: file, first: first, answers: answers) }
        }
    }
}

private struct TargetBoxes: View {
    let file: ClientFile
    let first: String
    @State var answers: TargetAnswers
    @State private var saving = false
    @State private var saved = false
    @State private var message = ""
    @Environment(\.dynamicTypeSize) private var typeSize

    private var targets: Profile {
        Profile(goal: answers.goal ?? .maintain, kcalTarget: Int(answers.kcal), proteinTargetG: Int(answers.protein), carbsTargetG: Int(answers.carbs), fatTargetG: Int(answers.fat))
    }

    var body: some View {
        let macros = targets.ownMacros, target = Targets(targets)
        let some = (1...2).contains(macros.count), all = macros.count == 3, bad = all && !Targets.own.contains(Double(target?.kcal ?? 0))
        let badBoxes = answers.kcalCheck.error != nil || [answers.protein, answers.carbs, answers.fat].contains { TargetAnswers.gramsCheck($0).error != nil }
        Group {
            Text("Leave calories and macros blank to use the estimate from \(first)’s own answers. Those answers stay private to \(first).").archivo(14).foregroundStyle(Color.quiet).padding(.top, -8)
            labelled("Goal") { Segmented(options: Profile.Goal.allCases.map { ($0, $0.words.name) }, picked: answers.goal ?? .maintain) { answers.goal = $0 } }
            FormBox(label: String(localized: "Daily calories"), value: answers.kcal, kind: .digits(5), check: answers.kcalCheck) { answers.kcal = $0 }
            labelled("Or set macros") {
                (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 16)) : AnyLayout(HStackLayout(alignment: .fieldBox, spacing: 12))) {
                    grams("Protein (g)", \.protein)
                    grams("Carbs (g)", \.carbs)
                    grams("Fat (g)", \.fat)
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                if some {
                    Text("Fill in protein, carbs and fat, or leave all three blank.").archivo(14).foregroundStyle(Color.quiet)
                } else if bad {
                    Text("The macros must come to 800 to 10,000 calories.").archivo(14).foregroundStyle(Color.wrong)
                } else if !badBoxes, let target {
                    Text("\(first)’s target").archivo(14).foregroundStyle(Color.quiet)
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(verbatim: whole(Double(target.kcal))).archivo(30, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.ink)
                        Text("kcal a day").archivo(14).foregroundStyle(Color.quiet)
                    }
                    Text(all ? "From the macros: 4 kcal a gram of protein or carbs, 9 of fat." : "Your number for them.").archivo(14).foregroundStyle(Color.quiet)
                } else if !badBoxes {
                    Text("\(first)’s own estimate is used.").archivo(14).foregroundStyle(Color.quiet)
                }
                if let weights = file.weights { latest(weights.last) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(16).group()
            if saved { Text("Saved. \(first) sees it on Calories.").archivo(14, weight: 500).foregroundStyle(Color.right) }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            Button(saving ? "Saving…" : "Save", action: save).buttonStyle(MainButton()).disabled(saving || some || bad || badBoxes)
        }
        .onChange(of: targets) { saved = false }
    }

    private func grams(_ label: String.LocalizationValue, _ part: WritableKeyPath<TargetAnswers, String>) -> some View {
        let text = answers[keyPath: part]
        return FormBox(label: String(localized: label), value: text, kind: .digits(4), check: TargetAnswers.gramsCheck(text)) { answers[keyPath: part] = $0 }
    }

    private func latest(_ last: WeighIn?) -> some View {
        let unit = Settings.unit
        return Group {
            if let last {
                let weight = plain(unit.from(kg: last.kg))
                if last.date == Day.today { Text("Latest weight \(weight) \(unit.rawValue), today.") } else {
                    Text("Latest weight \(weight) \(unit.rawValue), \(weekday(Day.date(last.date) ?? .now)).")
                }
            } else {
                Text("No weigh-ins yet.")
            }
        }
        .archivo(14).foregroundStyle(Color.quiet)
    }

    private func save() {
        (saving, saved, message) = (true, false, "")
        Task {
            do {
                try await file.save(targets)
                saved = true
            } catch {
                message = error.localizedDescription
            }
            saving = false
        }
    }
}
