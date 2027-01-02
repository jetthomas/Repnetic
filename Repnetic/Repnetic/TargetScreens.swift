import SwiftUI

extension Profile.Goal {
    var words: (name: String, about: String) {
        switch self {
        case .lose: (String(localized: "Lose weight"), String(localized: "500 kcal a day under what you burn"))
        case .maintain: (String(localized: "Maintain"), String(localized: "Eat what you burn"))
        case .leanBulk: (String(localized: "Lean bulk"), String(localized: "250 kcal a day over, for slow muscle gain"))
        case .bulk: (String(localized: "Bulk"), String(localized: "500 kcal a day over"))
        }
    }
}

extension Targets {
    static let levels: [(name: String, about: String)] = [
        (String(localized: "Sedentary"), String(localized: "Desk job, little exercise")),
        (String(localized: "Light"), String(localized: "Exercise 1 to 3 days a week")),
        (String(localized: "Moderate"), String(localized: "Exercise 3 to 5 days a week")),
        (String(localized: "Active"), String(localized: "Exercise 6 to 7 days a week")),
        (String(localized: "Very active"), String(localized: "Physical job plus training")),
    ]
}

func bodyWeightCheck(_ text: String, _ unit: WeightUnit) -> Check {
    let (least, most) = (unit.from(kg: 20), unit.from(kg: 500))
    return Check(text, least...most, String(localized: "Weight must be \(plain(least)) to \(most.formatted()) \(unit.rawValue)."))
}

// The boxes of the set-up steps and of the form that changes the target
struct TargetAnswers {
    let opened: Profile?
    let unit = Settings.unit
    var goal: Profile.Goal?
    var weight: String
    var height: String
    var birth: BirthDateField.Typed
    var sex: Profile.Sex?
    var activity: Int?
    var kcal: String
    var protein, carbs, fat: String

    init(_ p: Profile?) {
        opened = p
        weight = p?.weightKg.map { plain(Settings.unit.from(kg: $0)) } ?? ""
        height = p?.heightCm.map(plain) ?? ""
        birth = .init(p?.birthDate)
        (sex, activity) = (p?.sex, p?.activity)
        (goal, kcal, protein, carbs, fat) = (nil, "", "", "", "")
        takeTargets(from: p)
    }

    mutating func takeTargets(from p: Profile?) {
        goal = p?.goal
        kcal = p?.kcalTarget.map(String.init) ?? ""
        protein = p?.proteinTargetG.map(String.init) ?? ""
        carbs = p?.carbsTargetG.map(String.init) ?? ""
        fat = p?.fatTargetG.map(String.init) ?? ""
    }

    // Only a weight typed here is a weigh-in: left as it was, it's an old one
    var weighedIn: Bool { weight != (opened?.weightKg.map { plain(unit.from(kg: $0)) } ?? "") }

    var profile: Profile {
        Profile(
            goal: goal, birthDate: birth.date, sex: sex, heightCm: Double(height), activity: activity, kcalTarget: Int(kcal),
            proteinTargetG: Int(protein), carbsTargetG: Int(carbs), fatTargetG: Int(fat),
            // The exact weight while its box is as it was: 80 kg shown as 176.4 lb isn't 80.014
            weightKg: weighedIn ? Double(weight).map(unit.toKg) : opened?.weightKg)
    }

    var weightCheck: Check { bodyWeightCheck(weight, unit) }
    var heightCheck: Check { Check(height, 50...272, String(localized: "Height must be 50 to 272 cm.")) }
    var kcalCheck: Check { Check(kcal, Targets.own, String(localized: "A calorie target must be 800 to 10,000.")) }
    static func gramsCheck(_ text: String) -> Check { Check(text, 0...1000, String(localized: "Must be 1,000 g or less.")) }

    var hasRightAbout: Bool { weightCheck.error == nil && heightCheck.error == nil && (birth.isBlank || birth.error == nil) }
}

struct AboutBoxes: View {
    @Binding var answers: TargetAnswers
    var asksAge = true // not on the first visit, straight after signing up with it

    var body: some View {
        HStack(alignment: .fieldBox, spacing: 12) {
            FormBox(label: String(localized: "Weight (\(answers.unit.rawValue))"), value: answers.weight, kind: .decimal, check: answers.weightCheck) { answers.weight = $0 }
            FormBox(label: String(localized: "Height (cm)"), value: answers.height, kind: .decimal, check: answers.heightCheck) { answers.height = $0 }
        }
        if asksAge {
            BirthDateField(
                typed: $answers.birth, optional: true,
                hint: answers.birth.date != nil && answers.birth.date == answers.opened?.birthDate ? "From when you signed up." : nil)
        }
        labelled("Sex") {
            PickButton(
                label: String(localized: "Sex"),
                options: [(nil, String(localized: "Prefer not to say")), (.female, String(localized: "Female")), (.male, String(localized: "Male"))],
                picked: answers.sex, boxed: true) { answers.sex = $0 }
            Text("Only used in the calorie sum.").archivo(13).foregroundStyle(Color.quiet)
        }
    }
}

// The calorie target, set up for the first time: a goal, about you, how active, then the number
struct TargetSteps: View {
    @Environment(Calories.self) private var calories
    @State private var answers: TargetAnswers
    @State private var step = 1
    @State private var saving = false
    @State private var message = ""

    init(profile: Profile?) {
        _answers = State(initialValue: TargetAnswers(profile))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            steps
            TargetChoices(profile: answers.profile, save: saveOwn) { calories.skipTarget(true) }
        }
    }

    private var steps: some View {
        VStack(alignment: .leading, spacing: 16) {
            StepBar(step: step)
            Group {
                switch step {
                case 1:
                    title("What’s your goal?")
                    ForEach(Profile.Goal.allCases, id: \.self) { goal in PickRow(words: goal.words, on: answers.goal == goal) { answers.goal = goal } }
                case 2:
                    title("About you")
                    Text("Admins can't see any of your answers.").archivo(14).foregroundStyle(Color.quiet).padding(.top, -8)
                    AboutBoxes(answers: $answers)
                case 3:
                    title("How active are you?")
                    ForEach(1...5, id: \.self) { level in PickRow(words: Targets.levels[level - 1], on: answers.activity == level) { answers.activity = level } }
                default:
                    title("Your daily target")
                    if let estimate {
                        TargetNumbers(target: estimate)
                        if let raised = estimate.raised { TargetNote(raised: raised) }
                        Text("An estimate from your answers, not medical advice.").archivo(13).foregroundStyle(Color.quiet)
                    }
                }
            }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                if step > 1 { Button("Back") { go(to: step - 1) }.buttonStyle(MainButton(outline: true)) }
                Button(step < 4 ? Words.nextStep : saving ? "Saving…" : "Save") { step < 4 ? go(to: step + 1) : save() }
                    .buttonStyle(MainButton()).disabled(saving || !canGoOn(step))
            }
        }
        .padding(20).panel()
    }

    private var estimate: Targets? {
        var profile = answers.profile
        profile.kcalTarget = nil
        return Targets(profile)
    }

    private func canGoOn(_ step: Int) -> Bool {
        switch step {
        case 1: answers.goal != nil
        case 2: !answers.weight.isEmpty && !answers.height.isEmpty && answers.birth.date != nil && answers.hasRightAbout
        case 3: answers.activity != nil
        default: estimate != nil
        }
    }

    private func go(to next: Int) {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        withAnimation(.move) { step = next }
        AccessibilityNotification.ScreenChanged().post()
    }

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(22, weight: 700).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
    }

    private func save() {
        saving = true
        message = ""
        var profile = answers.profile
        profile.kcalTarget = nil
        Task {
            defer { saving = false }
            do { try await calories.saveFirst(profile, was: answers.opened, weighedIn: answers.weighedIn) } catch { message = error.localizedDescription }
        }
    }
}

// Their own numbers in `profile`, saved with whatever they'd answered by then
extension TargetSteps {
    private func saveOwn(_ profile: Profile) async throws {
        try await calories.saveFirst(profile, was: answers.opened, weighedIn: answers.weighedIn && profile.weightKg != nil)
    }
}

// Under the steps, whichever they're on: a target of their own, or none
struct TargetChoices: View {
    let profile: Profile
    let save: (Profile) async throws -> Void
    let skip: () -> Void
    @State private var typing = false

    var body: some View {
        VStack(spacing: 0) {
            row("Set my own target", "Already know your number? Type your calories, and macros if you like.", "Set") { typing = true }
            Color.cardEdge.frame(height: 1)
            row("Skip the target", "Log food without one. You can set it whenever you like.", "Skip", skip)
        }
        .panel()
        .sheet(isPresented: $typing) { OwnTarget(profile: profile, save: save) }
    }

    private func row(_ title: LocalizedStringKey, _ about: LocalizedStringKey, _ button: LocalizedStringKey, _ action: @escaping () -> Void) -> some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text(about).archivo(13).foregroundStyle(Color.quiet)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(button, action: action).buttonStyle(PillButton()).accessibilityLabel(title)
        }
        .padding(.horizontal, 20).padding(.vertical, 16)
    }
}

// Calories, or all three macros, which then make the calories
private struct OwnTarget: View {
    let profile: Profile
    let save: (Profile) async throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var kcal = ""
    @State private var protein = ""
    @State private var carbs = ""
    @State private var fat = ""
    @State private var saving = false
    @State private var message = ""

    private var macros: [Int] { [protein, carbs, fat].compactMap { Int($0) } }
    private var kcalCheck: Check { Check(kcal, Targets.own, String(localized: "A calorie target must be 800 to 10,000.")) }

    // nil while it isn't a target yet
    private var target: Targets? {
        guard (macros.isEmpty || macros.count == 3) && [protein, carbs, fat].allSatisfy({ TargetAnswers.gramsCheck($0).error == nil }),
            !kcal.isEmpty || macros.count == 3, let target = Targets(own), Targets.own.contains(Double(target.kcal)) else { return nil }
        return target
    }

    private var own: Profile {
        var own = profile
        own.goal = own.goal ?? .maintain
        own.kcalTarget = macros.isEmpty ? Int(kcal) : nil
        (own.proteinTargetG, own.carbsTargetG, own.fatTargetG) = macros.count == 3 ? (macros[0], macros[1], macros[2]) : (nil, nil, nil)
        return own
    }

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                SheetTitle(text: String(localized: "Set my own target"), about: "Type your calories, or all three macros and we add them up.")
                FormBox(label: String(localized: "Daily calories"), value: kcal, kind: .digits(5), check: kcalCheck) { kcal = $0 }
                HStack(alignment: .fieldBox, spacing: 12) {
                    FormBox(label: String(localized: "Protein (g)"), value: protein, kind: .digits(4), check: TargetAnswers.gramsCheck(protein)) { protein = $0 }
                    FormBox(label: String(localized: "Carbs (g)"), value: carbs, kind: .digits(4), check: TargetAnswers.gramsCheck(carbs)) { carbs = $0 }
                    FormBox(label: String(localized: "Fat (g)"), value: fat, kind: .digits(4), check: TargetAnswers.gramsCheck(fat)) { fat = $0 }
                }
                line
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                HStack(spacing: 8) {
                    Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                    Button(saving ? "Saving…" : "Save", action: send).buttonStyle(MainButton()).disabled(saving || target == nil)
                }
            }
        }
        .interactiveDismissDisabled(saving)
    }

    // What the numbers so far come to
    private var line: some View {
        Group {
            if (1...2).contains(macros.count) {
                Text("Fill in protein, carbs and fat, or leave all three blank.")
            } else if macros.count == 3 {
                if let target { Text("Your macros come to \(target.kcal.formatted()) kcal a day.") } else {
                    Text("Your macros must come to 800 to 10,000 calories.").foregroundStyle(Color.wrong)
                }
            } else if let target {
                Text("Left blank, we split it for you: \(target.proteinG) g protein, \(target.carbsG) g carbs, \(target.fatG) g fat.")
            } else {
                Text("Leave these blank and we split it for you.")
            }
        }
        .archivo(13).foregroundStyle(Color.quiet)
    }

    private func send() {
        saving = true
        message = ""
        Task {
            defer { saving = false }
            do {
                try await save(own)
                dismiss()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

// Daily calories in big, and the macros under them
struct TargetNumbers: View {
    let target: Targets

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(verbatim: whole(Double(target.kcal))).archivo(40, weight: 800).monospacedDigit().tracking(-1).foregroundStyle(Color.ink)
                    .lineLimit(1).minimumScaleFactor(0.5).layoutPriority(1)
                    .contentTransition(.numericText(value: Double(target.kcal)))
                Text("kcal a day").archivo(16).foregroundStyle(Color.quiet)
            }
            HStack(spacing: 8) {
                macro("Protein", target.proteinG, .plateBlue)
                macro("Carbs", target.carbsG, .plateYellow)
                macro("Fat", target.fatG, .plateGreen)
            }
        }
        .animation(.move, value: target)
    }

    private func macro(_ name: LocalizedStringKey, _ grams: Int, _ colour: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(name).archivo(13).foregroundStyle(Color.quiet)
            Text("\(grams) g").archivo(18, weight: 700).monospacedDigit().foregroundStyle(colour)
        }
        .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }
}

// Why an estimate is higher than their answers came to
struct TargetNote: View {
    let raised: Targets.Raised

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            switch raised {
            case .under18:
                Text("No calories taken off").archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text("You're under 18, so this is what you need to stay at your weight. Talk to a doctor before trying to lose weight.")
                    .archivo(14).foregroundStyle(Color.quiet)
            case .toLeast(let from, let least):
                Text("Your target was raised").archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text("Your answers came to \(from.formatted()) kcal. We don't go below \(least.formatted()) a day. Talk to a doctor before eating less.")
                    .archivo(14).foregroundStyle(Color.quiet)
            }
        }
    }
}

// Their own protein, carbs and fat: in a row, or under each other in the largest text sizes
struct MacroBoxes: View {
    @Binding var answers: TargetAnswers
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 16)) : AnyLayout(HStackLayout(alignment: .fieldBox, spacing: 12))) {
            grams("Protein (g)", \.protein)
            grams("Carbs (g)", \.carbs)
            grams("Fat (g)", \.fat)
        }
    }

    private func grams(_ label: String.LocalizationValue, _ part: WritableKeyPath<TargetAnswers, String>) -> some View {
        let text = answers[keyPath: part]
        return FormBox(label: String(localized: label), value: text, kind: .digits(4), check: TargetAnswers.gramsCheck(text)) { answers[keyPath: part] = $0 }
    }
}

// Every answer behind the target, to change it. Any can be left blank
struct TargetForm: View {
    @Environment(Calories.self) private var calories
    @Environment(\.dismiss) private var dismiss
    @State private var answers: TargetAnswers
    @State private var was: Profile // what's in the boxes was set by, to tell if their PT or another device has set others since
    @State private var saving = false
    @State private var message = ""

    init(profile: Profile) {
        _answers = State(initialValue: TargetAnswers(profile))
        _was = State(initialValue: profile)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Your calorie target").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text("Used only to estimate your calories. Admins can't see any of it, and every answer is optional.").archivo(14).foregroundStyle(Color.quiet)
                }
                estimate
                labelled("Goal") {
                    Segmented(options: Profile.Goal.allCases.map { ($0, $0.words.name) }, picked: answers.goal ?? .maintain) { answers.goal = $0 }
                }
                AboutBoxes(answers: $answers)
                labelled("Activity level") {
                    PickButton(
                        label: String(localized: "Activity level"),
                        options: [(nil, String(localized: "Choose…"))] + Targets.levels.indices.map { ($0 + 1, "\(Targets.levels[$0].name): \(Targets.levels[$0].about.lowercasedFirst)") },
                        picked: answers.activity, boxed: true) { answers.activity = $0 }
                }
                FormBox(label: String(localized: "Or set your own daily calories"), value: answers.kcal, kind: .digits(5), check: answers.kcalCheck) { answers.kcal = $0 }
                labelled("Or set your own macros") {
                    MacroBoxes(answers: $answers)
                }
                DeleteHealthData { dismiss() }
            }
            .padding(20).padding(.top, 12).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 8) {
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong).frame(maxWidth: .infinity, alignment: .leading) }
                HStack(spacing: 8) {
                    Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                    Button(saving ? "Saving…" : "Save", action: save).buttonStyle(MainButton()).disabled(saving || !isRight)
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 12).frame(maxWidth: 672).frame(maxWidth: .infinity)
            .background(Color.card).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
        }
        .presentationDragIndicator(.visible).presentationBackground(Color.card)
    }

    // MARK: What it comes to

    private var someMacros: Bool { (1...2).contains(answers.profile.ownMacros.count) }
    private var badMacros: Bool {
        answers.profile.ownMacros.count == 3 && !Targets.own.contains(Double(Targets(answers.profile)?.kcal ?? 0))
    }
    private var isRight: Bool {
        Targets(answers.profile) != nil && !someMacros && !badMacros && answers.hasRightAbout && answers.kcalCheck.error == nil
            && [answers.protein, answers.carbs, answers.fat].allSatisfy { TargetAnswers.gramsCheck($0).error == nil }
    }

    private var estimate: some View {
        VStack(alignment: .leading, spacing: 8) {
            if someMacros {
                Text("Fill in protein, carbs and fat, or leave all three blank.").archivo(14).foregroundStyle(Color.quiet)
            } else if badMacros {
                Text("Your macros must come to 800 to 10,000 calories.").archivo(14).foregroundStyle(Color.wrong)
            } else if let target = Targets(answers.profile) {
                TargetNumbers(target: target)
                Text(answers.profile.ownMacros.count == 3 ? "From your own macros: 4 kcal a gram of protein or carbs, 9 of fat."
                    : answers.kcal.isEmpty ? "An estimate; adjust it if your weight is not moving the way you want." : "Your own number.")
                    .archivo(13).foregroundStyle(Color.quiet)
                if let raised = target.raised { TargetNote(raised: raised) }
                Text("A general guide, not medical advice. Check with a doctor before a big change to how you eat.").archivo(13).foregroundStyle(Color.quiet)
            } else {
                Text("Fill in weight, height, date of birth and activity level for an estimate, or type your own calories or macros.")
                    .archivo(14).foregroundStyle(Color.quiet)
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).group()
    }

    private func save() {
        saving = true
        message = ""
        var profile = answers.profile
        profile.goal = profile.goal ?? .maintain
        Task {
            defer { saving = false }
            do {
                try await calories.save(profile, was: was, weighedIn: answers.weighedIn)
                dismiss()
            } catch {
                message = error.localizedDescription
                guard (error as? ApiError)?.status == 409 else { return }
                // Someone set others since: theirs go in the boxes, to look at before saving again
                try? await calories.loadProfile()
                if let now = calories.profile { (was, _) = (now, answers.takeTargets(from: now)) }
            }
        }
    }
}

extension String {
    var lowercasedFirst: String { prefix(1).lowercased() + dropFirst() }
}

// Everything about the member's body and food, after a yes
struct DeleteHealthData: View {
    var onDeleted: () -> Void = {}
    @Environment(Calories.self) private var calories
    @Environment(Stats.self) private var stats
    @State private var loading = false
    @State private var message = ""

    var body: some View {
        VStack(spacing: 8) {
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            ConfirmButton(
                "Delete my health data", title: "Delete your health data?",
                body: "Your answers, your weight log, your measurements, your water log, your saved meals and every food entry are deleted for good.", yes: "Delete"
            ) {
                loading = true
                message = ""
                Task {
                    defer { loading = false }
                    do {
                        try await calories.deleteHealthData()
                        stats.forgetHealthData()
                        onDeleted()
                    } catch {
                        message = error.localizedDescription
                    }
                }
            }
            .buttonStyle(TextButton()).disabled(loading)
        }
        .frame(maxWidth: .infinity)
    }
}
