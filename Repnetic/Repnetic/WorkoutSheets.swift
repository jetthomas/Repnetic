import SwiftUI

// The bar of an exercise, to load: a tap on a plate takes it off, one below adds it to each side, and the weight
// follows. A weight typed loads the plates for it. `use` nil: only to look at
struct PlateSheet: View {
    let unit: WeightUnit
    let use: ((Double, [Double]) -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var target: String
    @State private var side: [Double]
    // Both kept on this phone, for the pictures of the bar everywhere
    @State private var bar: Double
    @State private var top: Double

    init(weight: String, side: [Double], unit: WeightUnit, use: ((Double, [Double]) -> Void)?) {
        (self.unit, self.use) = (unit, use)
        _target = State(initialValue: weight)
        _side = State(initialValue: side)
        _bar = State(initialValue: Settings.bar(unit))
        _top = State(initialValue: Settings.topPlate(unit))
    }

    private var isTyped: Bool { (Double(target) ?? 0) > 0 }
    private var total: Double { loaded(side, bar: bar) }

    var body: some View {
        let most = unit.from(kg: 1000), tooHeavy = total > most
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                SheetTitle(text: String(localized: "Plates"))
                HStack(alignment: .bottom, spacing: 12) {
                    FormBox(label: String(localized: "lifted-weight", defaultValue: "Weight (\(unit.rawValue))"), value: target, kind: .decimal) { text in
                        guard text != target else { return }
                        target = text
                        side = fewest(text, top)
                    }
                    labelled("Bar") {
                        PickButton(label: String(localized: "Bar"), options: unit.bars.map { ($0, "\(plain($0)) \(unit.rawValue)") }, picked: bar, boxed: true) { new in
                            Settings.setBar(new, unit)
                            bar = new
                            if isTyped { load(side) }
                        }
                    }
                }
                Barbell(side: side, unit: unit) { i in load(side.indices.filter { $0 != i }.map { side[$0] }) }.padding(.horizontal, -20)
                Text(verbatim: line(most)).archivo(14).foregroundStyle(tooHeavy ? Color.wrong : Color.quiet)
                labelled("Add to each side") {
                    HStack(spacing: 6) {
                        ForEach(unit.plates.filter { $0 <= top }, id: \.self) { plate in
                            Button { load((side + [plate]).sorted(by: >)) } label: {
                                Text(verbatim: plain(plate)).archivo(15, weight: 600).foregroundStyle(Color.ink).lineLimit(1).minimumScaleFactor(0.6)
                                    .frame(maxWidth: .infinity, minHeight: 44).group().contentShape(.rect)
                            }
                            .buttonStyle(.plain).disabled(total + 2 * plate > most).opacity(total + 2 * plate > most ? 0.5 : 1)
                        }
                    }
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
                labelled("Biggest plate") {
                    PickButton(label: String(localized: "Biggest plate"), options: unit.plates.map { ($0, "\(plain($0)) \(unit.rawValue)") }, picked: top, boxed: true) { new in
                        Settings.setTopPlate(new, unit)
                        top = new
                        if side.contains(where: { $0 > new }) { side = fewest(target, new) }
                    }
                }
                HStack(spacing: 8) {
                    Button(use == nil ? "Done" : "Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                    if let use {
                        Button("Use \(plain(total)) \(unit.rawValue)") {
                            use(total, side)
                            dismiss()
                        }
                        .buttonStyle(MainButton()).disabled(!isTyped || tooHeavy)
                    }
                }
            }
        }
    }

    // "Each side: 25, 5", and what it makes when that isn't the weight typed
    private func line(_ most: Double) -> String {
        if !isTyped { return String(localized: "Type a weight to see the plates for each side.") }
        if total > most { return String(localized: "Weight must be 0 to \(plain(most)) \(unit.rawValue).") }
        let plates = side.isEmpty ? String(localized: "Just the bar.") : String(localized: "Each side: \(side.map(plain).joined(separator: ", "))")
        return total == Double(target) ? plates : plates + (side.isEmpty ? " " : ". ") + String(localized: "That makes \(plain(total)) \(unit.rawValue), the closest these plates get.")
    }

    private func fewest(_ text: String, _ top: Double) -> [Double] {
        platesEachSide(Double(text) ?? 0, bar: bar, have: unit.plates.filter { $0 <= top })
    }

    private func load(_ next: [Double]) {
        side = next
        target = plain(loaded(next, bar: bar))
    }
}

// How to do an exercise from the library (Plus): the muscles it works, then the steps. A step's "Tip: …" goes on a
// quiet line of its own, so the step reads on its own mid-set
struct HowToSteps: View {
    let exercise: LibraryExercise
    @Environment(Workouts.self) private var workouts
    @State private var steps: [String]?
    @State private var message = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            let main = exercise.primaryMuscles.map(named).formatted(.list(type: .and)), others = exercise.secondaryMuscles.map(named).formatted(.list(type: .and))
            Text(others.isEmpty ? "Works **\(main)**" : "Works **\(main)**, and also \(others)").archivo(15).foregroundStyle(Color.ink)
            if let steps {
                ForEach(steps.indices, id: \.self) { i in
                    let tip = steps[i].firstRange(of: /\s+(?=\(?Tip:)/)
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(verbatim: "\(i + 1)").archivo(16, weight: 700, width: 75).foregroundStyle(Color.quiet).frame(minWidth: 18, alignment: .leading)
                        VStack(alignment: .leading, spacing: 6) {
                            Text(verbatim: tip.map { String(steps[i][..<$0.lowerBound]) } ?? steps[i]).archivo(16).foregroundStyle(Color.ink)
                            if let tip { Text(verbatim: String(steps[i][tip.upperBound...])).archivo(14).foregroundStyle(Color.quiet) }
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            } else if !message.isEmpty {
                Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong)
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(24)
            }
        }
        .task {
            do { steps = try await workouts.steps(exercise.id) } catch { if !Task.isCancelled { message = error.localizedDescription } }
        }
    }
}

// The same in a pop-up of its own, from the menu of an exercise in the workout
struct HowToSheet: View {
    let exercise: LibraryExercise
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        if workouts.plus {
            TallSheet {
                SheetTitle(text: exercise.name)
                HowToSteps(exercise: exercise)
            } foot: {
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        } else {
            FittedSheet {
                VStack(alignment: .leading, spacing: 16) {
                    SheetTitle(text: exercise.name)
                    PlusNote(feature: String(localized: "How to do each exercise"))
                    Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
                }
            }
        }
    }
}

// The two questions only the member can answer about a workout in progress on two devices (DraftSync.swift)
struct DraftAsk: View {
    let ask: DraftSync.Ask
    let carryOn: () -> Void
    @Environment(Workouts.self) private var workouts

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                switch ask {
                case .two(let mine, let theirs, _):
                    SheetTitle(text: String(localized: "Two workouts in progress"), about: "Pick the one to carry on with. The other is saved to History with the sets you ticked.")
                    VStack(spacing: 0) {
                        row(mine, theirs: false)
                        Color.cardEdge.frame(height: 1)
                        row(theirs, theirs: true)
                    }
                    .group()
                case .late(let name, let finished, let sets):
                    let name = name.isEmpty ? String(localized: "Your workout") : name
                    SheetTitle(
                        text: finished ? String(localized: "\(name) was already finished") : String(localized: "\(name) was already discarded"),
                        about: late(finished, sets))
                    HStack(spacing: 8) {
                        Button(sets == 1 ? "Leave it out" : "Leave them out") { workouts.sync.settleLate(keep: false) }.buttonStyle(MainButton(outline: true))
                        Button(sets == 1 ? "Keep it" : "Keep them") { workouts.sync.settleLate(keep: true) }.buttonStyle(MainButton())
                    }
                }
            }
        }
    }

    private func late(_ finished: Bool, _ sets: Int) -> LocalizedStringKey {
        switch (finished, sets == 1) {
        case (true, true): "You finished it on another device. 1 set ticked here isn’t in it. Keep it as a separate workout?"
        case (true, false): "You finished it on another device. \(sets) sets ticked here aren’t in it. Keep them as a separate workout?"
        case (false, true): "You discarded it on another device. 1 set ticked here isn’t in it. Keep it as a separate workout?"
        case (false, false): "You discarded it on another device. \(sets) sets ticked here aren’t in it. Keep them as a separate workout?"
        }
    }

    private func row(_ draft: Draft, theirs: Bool) -> some View {
        let done = draft.sets.filter(\.done).count, name = draft.name.isEmpty ? String(localized: "Workout") : draft.name
        return HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: name).archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text(theirs ? "\(done) of \(draft.sets.count) sets done, on another device" : "\(done) of \(draft.sets.count) sets done, on this device")
                    .archivo(13).foregroundStyle(Color.quiet)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button("Carry on") {
                workouts.sync.pick(theirs: theirs)
                carryOn()
            }
            .buttonStyle(PillButton()).accessibilityLabel("Carry on with \(name)")
        }
        .padding(16)
    }
}
