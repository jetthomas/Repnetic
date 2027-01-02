import SwiftUI

// A new member's first visit, in place of an empty Home: a goal and how they train make a ready-made plan, and a few
// answers a calorie target. Nothing is saved until the last step
struct FirstDay: View {
    private enum Food: Equatable { case answers, own(Profile), none }

    let done: () -> Void
    @Environment(Workouts.self) private var workouts
    @Environment(Calories.self) private var calories
    @State private var step = 1
    @State private var goal: String?
    @State private var days = "3"
    @State private var equipment = "gym"
    @State private var answers: TargetAnswers
    @State private var food = Food.answers
    @State private var added: Set<String> = [] // already in when a later one failed: trying again adds only the rest
    @State private var saving = false
    @State private var message = ""

    init(profile: Profile?, done: @escaping () -> Void) {
        self.done = done
        _answers = State(initialValue: TargetAnswers(profile))
    }

    private static let about: [String: LocalizedStringResource] = [
        "muscle": "More sets, and a little more food than you burn", "strength": "Heavier weights for fewer reps",
        "fat": "Eat a little less, and lift to keep your muscle",
    ]
    private static let eats: [String: Profile.Goal] = ["muscle": .leanBulk, "strength": .maintain, "fat": .lose]
    private static let activity = ["2": 2, "3": 3, "4": 3, "5-6": 4] // days a week -> the level that covers them

    private var training: Training { .shared }
    private var chosen: Training.Goal { training.goals.first { $0.id == goal ?? "muscle" }! } // skipped: the usual sets and reps
    private var week: Training.Days { training.days.first { $0.id == days }! }
    private var split: Training.Choice { week.splits[0] } // where two fit, the first: Ready-made plans has them all
    private var plan: [PlannedRoutine] { Training.plan(goal: chosen.id, split: split.id, equipment: equipment, library: workouts.library) }

    private var fromAnswers: Profile {
        with(answers.profile) {
            $0.goal = goal.flatMap { Self.eats[$0] } ?? .maintain // skipped: neither more food nor less
            $0.activity = Self.activity[days]
            ($0.kcalTarget, $0.proteinTargetG, $0.carbsTargetG, $0.fatTargetG) = (nil, nil, nil, nil)
        }
    }
    private var profile: Profile? {
        switch food {
        case .answers: fromAnswers
        case .own(let own): own
        case .none: nil
        }
    }

    private var canGoOn: Bool {
        switch step {
        case 1: goal != nil
        case 2: true
        case 3: !answers.weight.isEmpty && !answers.height.isEmpty && answers.hasRightAbout && Targets(fromAnswers) != nil
        default: !plan.isEmpty
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text(verbatim: "Repnetic").archivo(20, weight: 700, width: 75).foregroundStyle(Color.ink)
                    Spacer()
                    Button("Do this later", action: done).buttonStyle(TextButton(quiet: true)).disabled(saving)
                }
                StepBar(step: step)
                switch step {
                case 1: aims
                case 2: training_
                case 3: about
                default: ready
                }
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                HStack(spacing: 8) {
                    if step > 1 { Button("Back") { go(to: step - 1) }.buttonStyle(MainButton(outline: true)).frame(maxWidth: 96).disabled(saving) }
                    Button(step < 4 ? Words.nextStep : saving ? "Saving…" : "Start with this plan") {
                        if step == 3 { food = .answers }
                        step < 4 ? go(to: step + 1) : save()
                    }
                    .buttonStyle(MainButton()).disabled(saving || !canGoOn)
                }
                if step == 3 {
                    TargetChoices(profile: with(fromAnswers) { if answers.weight.isEmpty { $0.weightKg = nil } }, save: { own in
                        food = .own(own)
                        go(to: 4)
                    }, skip: {
                        food = .none
                        go(to: 4)
                    })
                }
                if step < 3 { Button("Skip this step", action: skip).buttonStyle(TextButton(quiet: true)).frame(maxWidth: .infinity).padding(.top, -8) }
                if step == 4 { Text("You can change all of it later.").archivo(13).foregroundStyle(Color.quiet).frame(maxWidth: .infinity) }
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively).background(Color.page)
        .task { try? await workouts.loadLibrary() }
    }

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
    }

    // MARK: The steps

    @ViewBuilder private var aims: some View {
        title("What do you want to do?")
        ForEach(training.goals) { option in
            PickRow(words: (option.name, Self.about[option.id].map { String(localized: $0) } ?? ""), on: goal == option.id) { goal = option.id }
        }
    }

    @ViewBuilder private var training_: some View {
        title("How do you train?")
        labelled("Days a week") { Segmented(options: training.days.map { ($0.id, $0.id.replacingOccurrences(of: "-", with: "–")) }, picked: days) { days = $0 } }
        labelled("Where") { Segmented(options: training.equipment.map { ($0.id, named($0.name)) }, picked: equipment) { equipment = $0 } }
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: named(split.name)).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink)
            Text(verbatim: plan.map(\.name).joined(separator: ", ")).archivo(14).foregroundStyle(Color.quiet)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    @ViewBuilder private var about: some View {
        VStack(alignment: .leading, spacing: 6) {
            title("About you")
            Text("For a daily calorie target.").archivo(14).foregroundStyle(Color.quiet)
        }
        AboutBoxes(answers: $answers, asksAge: false)
    }

    @ViewBuilder private var ready: some View {
        title("Your plan is ready")
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: named(split.name)).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink)
                Text("\(week.name) a week, \(range(0)) sets of \(range(1))").archivo(14).foregroundStyle(Color.quiet)
            }
            ForEach(plan) { routine in
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: routine.name).archivo(15, weight: 600).foregroundStyle(Color.ink)
                    Text(verbatim: routine.rows.map(\.name).joined(separator: ", ")).archivo(13).foregroundStyle(Color.quiet)
                }
            }
            if plan.isEmpty { ProgressView().frame(maxWidth: .infinity).padding(24) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        VStack(alignment: .leading, spacing: 12) {
            Text("Calories").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink)
            if let target = profile.flatMap({ Targets($0) }) {
                TargetNumbers(target: target)
                if let raised = target.raised { TargetNote(raised: raised) }
                Text(food == .answers ? "An estimate from your answers, not medical advice." : "Your own number.").archivo(13).foregroundStyle(Color.quiet)
            } else {
                Text("No target. You can log food without one, and set it on the Calories page whenever you like.").archivo(14).foregroundStyle(Color.quiet)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    // "3 to 4", from what the big lifts and the others get: sets (0) or reps (1)
    private func range(_ i: Int) -> String {
        let (a, b) = (chosen.main[i], chosen.other[i])
        return a == b ? String(a) : String(localized: "\(min(a, b)) to \(max(a, b))")
    }

    // MARK: Going on

    private func go(to next: Int) {
        message = ""
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        withAnimation(.move) { step = next }
        AccessibilityNotification.ScreenChanged().post()
    }

    // On without an answer: the plan then goes by the usual one
    private func skip() {
        if step == 1 { goal = nil } else { (days, equipment) = ("3", "gym") }
        go(to: step + 1)
    }

    private func save() {
        saving = true
        message = ""
        Task {
            defer { saving = false }
            do {
                if let profile { try await calories.saveFirst(profile, was: answers.opened, weighedIn: answers.weighedIn && profile.weightKg != nil) } else { calories.skipTarget(true) }
                try await workouts.addRoutines(plan.filter { !added.contains($0.name) }) { added.insert($0.name) }
                done()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}
