import SwiftUI

// The first page: this week, the routine to do next, today's calories, the last 7 days, and every workout done
struct HomeScreen: View {
    private enum Open: Identifiable {
        case plans, calendar, past(Int), food(Meal)
        var id: String {
            switch self {
            case .plans: "plans"
            case .calendar: "calendar"
            case .past(let id): "past-\(id)"
            case .food(let meal): "food-\(meal)"
            }
        }
    }

    @Environment(Workouts.self) private var workouts
    @Environment(Tabs.self) private var go
    @State private var open: Open?
    @State private var all = false // History shows every workout, not only the latest
    @State private var message = ""
    @State private var logged = 0 // each food logged buzzes
    @AppStorage("show-workout") private var showsWorkout = true
    @AppStorage("show-calories") private var showsCalories = true

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                WeekRow()
                ForEach(workouts.invites ?? []) { invite in InviteCard(invite: invite) }
                if showsWorkout || workouts.draft != nil { top }
                if showsWorkout, workouts.history?.isEmpty == false { YearRow(seasonal: true) }
                if !workouts.sync.note.isEmpty { Text(verbatim: workouts.sync.note).archivo(14).foregroundStyle(Color.quiet) }
                if workouts.stillToSend > 0 {
                    Text(workouts.stillToSend == 1 ? "1 workout is saved on this phone and will upload when you're back online."
                        : "\(workouts.stillToSend) workouts are saved on this phone and will upload when you're back online.")
                        .archivo(14).foregroundStyle(Color.quiet)
                }
                if let refused = workouts.refused { RefusedCard(item: refused) }
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                if showsCalories { CaloriesCard { open = .food($0) } }
                if showsWorkout, workouts.history?.isEmpty == false { WeekCard() }
                history
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .refreshable { await load() }
        .task { await load() }
        .sensoryFeedback(.success, trigger: logged)
        .sheet(item: $open) { sheet in
            switch sheet {
            case .plans: PlansSheet()
            case .calendar: CalendarSheet { open = nil }
            case .past(let id): PastSheet(id: id, from: .home) { open = nil }
            case .food(let meal): FoodSheet(meal: meal, date: Day.today) { logged += 1 }
            }
        }
    }

    private func load() async {
        async let invites: Void = workouts.loadInvites()
        do {
            try await workouts.loadLists()
            message = ""
        } catch {
            // Without signal, what was kept from last time is shown and says enough
            if !Task.isCancelled, isAnswer(error) || workouts.history == nil { message = error.localizedDescription }
        }
        await invites
    }

    // The workout in progress to go back to, else the routine to do next, else a plain start
    @ViewBuilder private var top: some View {
        if let draft = workouts.draft {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(workouts.sync.isFromElsewhere ? "Workout in progress, from another device" : "Workout in progress").archivo(14).foregroundStyle(Color.quiet)
                    Text(verbatim: draft.name.isEmpty ? String(localized: "Workout") : draft.name).archivo(30, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text("\(draft.sets.filter(\.done).count) of \(draft.sets.count) sets done").archivo(14).foregroundStyle(Color.quiet)
                }
                Button { go(.workout) } label: { Label("Resume workout", systemImage: "play.fill") }.buttonStyle(MainButton(red: true))
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        } else if let routines = workouts.routines, let history = workouts.history, workouts.sync.isChecked {
            if let next = nextRoutine(routines, history) {
                NextUp(routine: next.routine, last: next.last).id(next.routine.id)
            } else {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Workout").archivo(30, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                        Text(history.isEmpty ? routines.isEmpty ? "No workouts yet. Start one, or follow a ready-made plan." : "No workouts yet. Start your first one."
                            : "Make a routine on the Workout tab and the next one shows here.")
                            .archivo(14).foregroundStyle(Color.quiet)
                    }
                    VStack(spacing: 4) {
                        if routines.isEmpty { Button("Ready-made plans") { open = .plans }.buttonStyle(MainButton(red: true)) }
                        Button("Start empty workout") {
                            workouts.start()
                            go(.workout)
                        }
                        .buttonStyle(TextButton(quiet: true)).frame(maxWidth: .infinity)
                    }
                    .padding(.bottom, -8)
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
            }
        } else if message.isEmpty {
            NextUpWaiting()
        }
    }

    @ViewBuilder private var history: some View {
        if let history = workouts.history, !history.isEmpty {
            let shown = all ? history : Array(history.prefix(5))
            HStack {
                Text("History").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Spacer()
                Button("Calendar") { open = .calendar }.buttonStyle(PillButton())
            }
            .padding(.bottom, -6)
            LazyVStack(spacing: 0) {
                ForEach(shown) { workout in
                    PastRow(workout: workout) { open = .past(workout.id) }
                        .task { if all, workout.id == shown.last?.id { await older() } } // more before the end is reached
                }
            }
            if !all, history.count > 5 || workouts.hasMore {
                Button("Show all workouts") { all = true }.buttonStyle(MainButton(outline: true)).padding(.top, -4)
            } else if all, workouts.hasMore {
                Button("Show older workouts") { Task { await older() } }.buttonStyle(MainButton(outline: true)).padding(.top, -4)
            }
        }
    }

    private func older() async {
        guard workouts.hasMore else { return }
        do { try await workouts.loadOlder() } catch { if !Task.isCancelled { message = error.localizedDescription } }
    }
}

// MARK: This week

private struct WeekRow: View {
    @Environment(Workouts.self) private var workouts

    var body: some View {
        let today = Day.today, all = workouts.days ?? workouts.history.map { Set($0.map { Day.of($0.date) }) }
        let trained = workouts.fillsToday ? all?.subtracting([today]) : all // as it was, for a moment
        VStack(spacing: 14) {
            HStack {
                Text(Date.now, format: .dateTime.weekday(.wide).day().month(.wide)).foregroundStyle(Color.quiet).archivo(14)
                Spacer()
                if let trained {
                    let weeks = Week.streak(trained)
                    Text(trained.isEmpty ? "No streak yet" : weeks == 0 ? "Start a new streak" : "\(weeks) week streak")
                        .archivo(14, weight: trained.isEmpty ? 400 : 700).foregroundStyle(trained.isEmpty ? Color.quiet : Color.ink)
                        .contentTransition(.numericText(value: Double(weeks)))
                } else {
                    Grey(width: 92, height: 17)
                }
            }
            HStack(spacing: 0) {
                ForEach(Week.days(), id: \.self) { date in day(date, trained, today) }
            }
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        }
        .task(id: workouts.fillsToday) {
            guard workouts.fillsToday else { return }
            if Animation.move != nil { try? await Task.sleep(for: .seconds(0.45)) } // once Home is on screen
            withAnimation(Animation.move.map { _ in .smooth(duration: 0.45) }) { workouts.fillsToday = false }
        }
    }

    private func day(_ date: Date, _ trained: Set<String>?, _ today: String) -> some View {
        let day = Day.of(date), isToday = day == today, did = trained?.contains(day) == true, ahead = day > today
        return VStack(spacing: 8) {
            Text(isToday ? String(localized: "today-short", defaultValue: "Today") : date.formatted(.dateTime.weekday(.abbreviated)))
                .archivo(13, weight: isToday ? 700 : 400).foregroundStyle(isToday ? Color.ink : Color.quiet).lineLimit(1).minimumScaleFactor(0.7)
            ZStack {
                Circle().fill(trained == nil ? Color.muted : did ? Color.plateRed : isToday ? Color.ink : ahead ? Color.clear : Color.muted)
                if trained != nil {
                    if ahead { Circle().strokeBorder(Color.cardEdge) }
                    if did {
                        Image(systemName: "checkmark").font(.system(size: 13, weight: .bold)).foregroundStyle(.white)
                    } else {
                        Text(verbatim: String(Calendar(identifier: .gregorian).component(.day, from: date))).archivo(14, weight: 600)
                            .foregroundStyle(isToday ? Color.onInk : Color.quiet).minimumScaleFactor(0.6)
                    }
                }
            }
            .frame(width: 36, height: 36).animation(nil, value: did).bounces(!isToday || !workouts.fillsToday)
        }
        .frame(maxWidth: .infinity).accessibilityElement().accessibilityLabel(Text(date, format: .dateTime.weekday(.wide)))
        .accessibilityValue(did ? "trained" : ahead ? "coming up" : isToday ? "today" : "no workout")
    }
}

// MARK: What to do next

private struct NextUp: View {
    let routine: Routine
    let last: Date?
    @Environment(Workouts.self) private var workouts
    @Environment(Tabs.self) private var go
    @State private var best: Bests?
    @State private var starting = false

    var body: some View {
        let first = routine.exercises[0], unit = Settings.unit
        let lift = WorkExercise(exerciseId: first.exerciseId, name: first.name, equipment: first.equipment, bests: best ?? Bests())
        // The weight its first set opens with. None yet for one never done
        let tip = lift.suggestion(unit), kg = tip?.topKg ?? first.weightKg ?? best?.previous.first?.weightKg ?? 0
        let weight = unit.from(kg: kg)
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Up next").archivo(14).foregroundStyle(Color.quiet)
                Text(verbatim: routine.name).archivo(30, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                if let last { Text("Last done \(last, format: .dateTime.weekday(.abbreviated).day().month(.abbreviated))").archivo(14).foregroundStyle(Color.quiet) }
            }
            if first.equipment == "barbell" { Barbell(side: plates(for: weight, unit, chosen: nil), unit: unit).padding(.horizontal, -20) }
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(verbatim: weight > 0 ? "\(first.name), \(plain(weight)) \(unit.rawValue)" : first.name).archivo(16, weight: 600).foregroundStyle(Color.ink)
                    Spacer(minLength: 0)
                    Text("First exercise").archivo(13).foregroundStyle(Color.quiet).fixedSize()
                }
                if let tip {
                    Text(tip.up ? "Up from last time: you hit every rep." : "Same as last time: aim to hit every rep.").archivo(13).foregroundStyle(Color.quiet)
                } else if workouts.plus, best == nil {
                    Text("Same as last time: aim to hit every rep.").archivo(13).hidden() // its place held while the weight loads
                }
            }
            VStack(spacing: 4) {
                Button { start() } label: { Label(starting ? "Starting…" : "Start workout", systemImage: "play.fill") }.buttonStyle(MainButton(red: true)).disabled(starting)
                Button("Pick another routine") { go(.workout) }.buttonStyle(TextButton(quiet: true)).frame(maxWidth: .infinity)
            }
            .padding(.bottom, -8)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        // Not asked for when the routine's own weight is all there is to show
        .task(id: "\(first.exerciseId) \(first.reps ?? 0) \(last?.description ?? "")") {
            guard workouts.plus || first.weightKg == nil else { return }
            // On its own: coming here from the Workout tab cancels this card's task, and it isn't run again
            Task {
                let found = await workouts.bests(first.exerciseId, reps: first.reps)
                if best == nil || !found.previous.isEmpty { best = found } // no signal: keep what is on screen
            }
        }
    }

    private func start() {
        starting = true
        Task {
            await workouts.start(routine)
            starting = false
            go(.workout)
        }
    }
}

// Its place held while the lists load, so the cards under it don't move
private struct NextUpWaiting: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Up next").archivo(14).foregroundStyle(Color.quiet)
                Grey(width: 120, height: 28, radius: 8)
                Grey(width: 150, height: 14)
            }
            Barbell(side: [], unit: Settings.unit).padding(.horizontal, -20)
            Grey(width: 190, height: 16)
            VStack(spacing: 4) {
                Button {} label: { Label("Start workout", systemImage: "play.fill") }.buttonStyle(MainButton(red: true))
                Button("Pick another routine") {}.buttonStyle(TextButton(quiet: true)).frame(maxWidth: .infinity)
            }
            .disabled(true).padding(.bottom, -8)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        .accessibilityElement(children: .ignore).accessibilityLabel("Loading")
    }
}

private struct InviteCard: View {
    let invite: Invite
    @Environment(Workouts.self) private var workouts
    @Environment(Session.self) private var session
    @Environment(Tabs.self) private var go
    @State private var saving = false
    @State private var message = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("\(invite.name) wants to be your PT").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            // A PT's own PT is in Account
            Text(session.account?.isCoach == true
                ? "If you accept, they’ll see your workouts, food log and weigh-ins, and can change your routines and calorie targets. Your water, body measurements and profile photo stay private. You can end it at any time."
                : "If you accept, they’ll see your workouts, food log and weigh-ins, and can change your routines and calorie targets. Your water, body measurements and profile photo stay private. You can end it at any time from the PT tab.")
                .archivo(14).foregroundStyle(Color.quiet)
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                Button("Decline") { answer(false) }.buttonStyle(MainButton(outline: true))
                Button("Accept") { answer(true) }.buttonStyle(MainButton())
            }
            .disabled(saving).padding(.top, 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    private func answer(_ yes: Bool) {
        saving = true
        message = ""
        Task {
            do {
                try await workouts.answer(invite, accept: yes)
                if yes {
                    session.coached(hasPt: true, pastPt: session.account?.pastPt == true)
                    if session.account?.isCoach != true { go(.coach) }
                }
            } catch {
                message = error.localizedDescription
            }
            saving = false
        }
    }
}

// A workout the server won't take. Opened again, it can be fixed and finished, instead of losing every set in it
private struct RefusedCard: View {
    let item: Waiting
    @Environment(Workouts.self) private var workouts
    @Environment(Tabs.self) private var go
    @State private var message = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("A workout couldn't be saved").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            Text(verbatim: item.refused ?? "").archivo(14).foregroundStyle(Color.wrong)
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.ink) }
            HStack(spacing: 8) {
                Button("Open it to fix") {
                    guard workouts.draft == nil else { return message = String(localized: "Finish or discard the workout in progress first, then open this one.") }
                    workouts.reopen(item)
                    go(.workout)
                }
                .buttonStyle(PillButton())
                ConfirmButton(
                    "Discard it", title: "Discard this workout?",
                    body: "The server refused it, so it can't be saved. Discarding deletes it from this phone.", yes: "Discard") { workouts.drop(item) }
                    .buttonStyle(TextButton())
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }
}

// MARK: Today's calories

private struct CaloriesCard: View {
    let add: (Meal) -> Void
    @Environment(Calories.self) private var calories
    @Environment(\.scenePhase) private var scenePhase
    @Environment(Tabs.self) private var go
    @State private var today = Day.today
    @State private var failed = false

    var body: some View {
        let foods = calories.foods(on: today).map(\.food)
        VStack(alignment: .leading, spacing: 16) {
            Button { go(.calories) } label: {
                Text("Calories").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityAddTraits(.isHeader)
            if calories.hasProfile, calories.target == nil, !calories.skipsTarget {
                Text("Set a goal to see how much is left to eat each day.").archivo(14).foregroundStyle(Color.quiet).padding(.top, -10)
                Button("Set up calories") { go(.calories) }.buttonStyle(MainButton(outline: true))
            } else if calories.hasProfile, calories.isLoaded(today) || !foods.isEmpty {
                KcalNumbers(foods: foods, target: calories.target).fillsOnce(.home, when: !foods.isEmpty)
                let meal = Meal.now()
                Button("Add food to \(meal.name)") { add(meal) }.buttonStyle(MainButton(outline: true))
                if calories.target == nil {
                    Button("Set a target") {
                        calories.skipTarget(false)
                        go(.calories)
                    }
                    .buttonStyle(TextButton(quiet: true)).frame(maxWidth: .infinity).padding(.vertical, -8)
                }
            } else if failed {
                Text("Today's calories couldn't load.").archivo(14).foregroundStyle(Color.quiet)
                Button("Try again") { Task { _ = await load() } }.buttonStyle(PillButton())
            } else {
                HStack(spacing: 20) {
                    Circle().fill(Color.muted).frame(width: 124, height: 124)
                    VStack(spacing: 12) {
                        Grey(height: 32, radius: 8)
                        Grey(height: 14)
                        Grey(height: 14)
                    }
                }
                .accessibilityElement().accessibilityLabel("Loading")
            }
        }
        .padding(20).panel()
        .onChange(of: scenePhase) { today = Day.today }
        .task(id: today) { await untilConnected(load) }
    }

    private func load() async -> Bool {
        do {
            async let day: Void = calories.load(today)
            try await calories.loadProfile()
            try await day
            failed = false
            return true
        } catch {
            if !Task.isCancelled { failed = true }
            return isAnswer(error)
        }
    }
}

// What was eaten and what's left of the target, in rings. No target: only what was eaten
struct KcalNumbers: View {
    let foods: [Food]
    let target: Targets?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let eaten = foods.total(\.kcal)
        let macros: [Macro] = [
            .init("Protein", foods.total(\.proteinG), target?.proteinG, .plateBlue), .init("Carbs", foods.total(\.carbsG), target?.carbsG, .plateYellow),
            .init("Fat", foods.total(\.fatG), target?.fatG, .plateGreen),
        ]
        let left = target.map { Double($0.kcal) - eaten }
        let head = HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(verbatim: whole(left.map(abs) ?? eaten)).archivo(36, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.ink).contentTransition(.numericText(value: eaten))
            Text(left == nil ? "kcal eaten" : left! < 0 ? "kcal over" : "kcal left").archivo(16).foregroundStyle(Color.quiet)
        }
        .lineLimit(1).minimumScaleFactor(0.6).accessibilityElement(children: .combine)
        if target != nil {
            // Side by side, or under each other in the largest text sizes
            (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 16)) : AnyLayout(HStackLayout(spacing: 20))) {
                MacroRings(macros: macros)
                VStack(alignment: .leading, spacing: 4) {
                    head.padding(.bottom, 4)
                    ForEach(macros.indices, id: \.self) { MacroLine(macro: macros[$0]) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                head
                HStack(spacing: 12) {
                    ForEach(macros.indices, id: \.self) { i in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(macros[i].name).archivo(13, weight: 600).foregroundStyle(macros[i].colour)
                            Text(verbatim: "\(whole(macros[i].have)) g").archivo(18, weight: 700).monospacedDigit().foregroundStyle(Color.ink).lineLimit(1).minimumScaleFactor(0.6)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
                    }
                }
            }
        }
    }
}

struct Macro {
    let name: LocalizedStringKey, have: Double, goal: Int?, colour: Color

    init(_ name: LocalizedStringKey, _ have: Double, _ goal: Int?, _ colour: Color) { (self.name, self.have, self.goal, self.colour) = (name, have, goal, colour) }
}

// One ring inside another, each as full as its goal
struct MacroRings: View {
    let macros: [Macro]
    @Environment(\.filled) private var filled

    var body: some View {
        ZStack {
            ForEach(macros.indices, id: \.self) { i in
                let part = macros[i].goal.map { $0 == 0 ? 0 : min(1, macros[i].have / Double($0)) } ?? 0, inset = 5.5 + 12 * CGFloat(i)
                Circle().inset(by: inset).stroke(Color.muted, lineWidth: 9)
                if part > 0 { Circle().inset(by: inset).trim(from: 0, to: part * filled).stroke(macros[i].colour, style: .init(lineWidth: 9, lineCap: .round)).rotationEffect(.degrees(-90)).environment(\.layoutDirection, .leftToRight) }
            }
        }
        .frame(width: 124, height: 124).accessibilityHidden(true)
    }
}

struct MacroLine: View {
    let macro: Macro

    var body: some View {
        HStack(spacing: 4) {
            Text(macro.name).archivo(15, weight: 600).foregroundStyle(macro.colour)
            Spacer(minLength: 0)
            Text("\(Text(verbatim: whole(macro.have)).foregroundStyle(Color.ink)) of \(macro.goal ?? 0) g").archivo(15).monospacedDigit().foregroundStyle(Color.quiet)
        }
        .lineLimit(1).minimumScaleFactor(0.7).accessibilityElement(children: .combine)
    }
}

// MARK: The last 7 days

private struct WeekCard: View {
    @Environment(Workouts.self) private var workouts

    var body: some View {
        let week = Week.totals(workouts.history ?? [])
        let trained = (workouts.muscles ?? []).filter { $0.sets > 0 }.sorted { $0.sets > $1.sets }
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Last 7 days").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text(week.workouts == 0 ? "No workouts in the last 7 days." : "The redder the muscle, the more sets.").archivo(13).foregroundStyle(Color.quiet)
            }
            if week.workouts > 0 {
                BodyMap(shades: Dictionary(trained.map { ($0.muscle, Week.shade($0.sets)) }, uniquingKeysWith: max))
                    .accessibilityElement().accessibilityLabel("Sets for each muscle")
                    .accessibilityValue(trained.map { "\(named($0.muscle)) \(plain($0.sets))" }.joined(separator: ", "))
                Color.cardEdge.frame(height: 1)
                Figures(list: Week.figures(workouts.history ?? []))
            }
            NavigationLink("See progress", value: AppPage.progress(from: .home)).buttonStyle(MainButton(outline: true))
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }
}

// Front and back, each muscle as red as `shades` says (0 to 1). The website's outlines (gym-web/src/musclemap.jsx):
// one half of each, drawn again mirrored. `cut`: the lines between them, the colour of the card behind. A tap gives the
// muscle under it, and the `picked` one has a line round it
struct BodyMap: View {
    let shades: [String: Double]
    var height: CGFloat = 264 // of the figures with the names under them
    var labels = false
    var cut = Color.card
    var picked: String?
    var onTap: ((String) -> Void)?

    private static let sides: [(shapes: Training.Shapes, dx: Double)] = [(Training.shared.front, -36), (Training.shared.back, 114)]

    private static func path(_ points: [Double], _ dx: Double, _ mirrored: Bool) -> Path {
        var path = Path()
        path.addLines(stride(from: 0, to: points.count, by: 2).map { i in CGPoint(x: dx + (mirrored ? 200 - points[i] : points[i]), y: points[i + 1]) })
        path.closeSubpath()
        return path
    }

    private func muscle(at place: CGPoint, in width: CGFloat) -> String? {
        let scale = height / 332, spot = CGPoint(x: (place.x - (width - 278 * scale) / 2) / scale, y: place.y / scale)
        return Self.sides.lazy.flatMap { side in side.shapes.lazy.filter { $0.value.contains { shape in [false, true].contains { Self.path(shape, side.dx, $0).contains(spot) } } } }.first?.key
    }

    var body: some View {
        Canvas { context, size in
            let scale = height / 332, training = Training.shared
            context.translateBy(x: (size.width - 278 * scale) / 2, y: 0)
            context.scaleBy(x: scale, y: scale)
            for (shapes, dx) in Self.sides {
                func draw(_ points: [Double], _ fill: Color, sheen: Bool) {
                    for mirrored in [false, true] {
                        let path = Self.path(points, dx, mirrored)
                        context.fill(path, with: .color(fill))
                        // Light from the top left, so each muscle reads as rounded, not flat
                        if sheen {
                            let box = path.boundingRect
                            context.fill(path, with: .linearGradient(
                                Gradient(stops: [.init(color: .white.opacity(0.16), location: 0), .init(color: .white.opacity(0.03), location: 0.45), .init(color: .black.opacity(0.22), location: 1)]),
                                startPoint: box.origin, endPoint: CGPoint(x: box.minX + box.width * 0.35, y: box.maxY)))
                        }
                        context.stroke(path, with: .color(cut), style: .init(lineWidth: 1.6, lineJoin: .round))
                    }
                }
                for shape in training.figure { draw(shape, .muted, sheen: false) }
                for (muscle, list) in shapes {
                    for shape in list { draw(shape, Color.muted.mix(with: .plateRed, by: shades[muscle] ?? 0), sheen: true) }
                }
                for shape in picked.flatMap({ shapes[$0] }) ?? [] {
                    for mirrored in [false, true] { context.stroke(Self.path(shape, dx, mirrored), with: .color(.ink), style: .init(lineWidth: 1.6, lineJoin: .round)) }
                }
                if labels {
                    let name = dx < 0 ? Text("Front") : Text(String(localized: "back-of-body", defaultValue: "Back"))
                    context.draw(name.font(Archivo.font(13, 500, 100, .large)).foregroundStyle(Color.quiet), at: CGPoint(x: dx + 100, y: 322))
                }
            }
        }
        .overlay {
            if let onTap {
                GeometryReader { space in Color.clear.contentShape(.rect).onTapGesture { place in if let hit = muscle(at: place, in: space.size.width) { onTap(hit) } } }
            }
        }
        .frame(height: labels ? height : height - 20)
    }
}
