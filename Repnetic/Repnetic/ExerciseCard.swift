import SwiftUI

// "80 × 8" from last time; "+10 × 8" when the 10 was added to the member's body weight
private func lastTime(_ last: LastSet?, _ exercise: WorkExercise, _ unit: WeightUnit) -> String? {
    guard let kg = last?.weightKg, let reps = last?.reps else { return nil }
    return "\(exercise.isBodyweight && kg > 0 ? "+" : "")\(plain(unit.from(kg: kg))) × \(reps)"
}

// An exercise that isn't open: a mark per set, red once it's ticked. A tap opens it
struct ExerciseRow: View {
    let exercise: WorkExercise
    let unit: WeightUnit
    var hasHandle = false // room for it at the end
    let open: () -> Void

    var body: some View {
        let done = exercise.sets.filter(\.done).count
        Button(action: open) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: exercise.name).archivo(17, weight: 600, width: 75).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                    Group {
                        if done == exercise.sets.count {
                            Text("Done")
                        } else if let last = lastTime(exercise.bests.previous.first { $0.type != .warmup && $0.reps != nil }, exercise, unit) {
                            Text(exercise.sets.count == 1 ? "1 set, last \(last)" : "\(exercise.sets.count) sets, last \(last)")
                        } else {
                            Text(exercise.sets.count == 1 ? "1 set" : "\(exercise.sets.count) sets")
                        }
                    }
                    .archivo(13).foregroundStyle(Color.quiet)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                HStack(spacing: 4) {
                    ForEach(exercise.sets) { set in
                        Capsule().fill(set.done ? Color.plateRed : Color.ink.opacity(0.18)).frame(minWidth: 4, maxWidth: 18).frame(height: 6)
                    }
                }
                .frame(maxWidth: 120, alignment: .trailing).fixedSize(horizontal: exercise.sets.count < 6, vertical: false)
                .accessibilityHidden(true)
            }
            .padding(.leading, 16).padding(.trailing, hasHandle ? 48 : 16).frame(minHeight: 68).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(done > 0 && done < exercise.sets.count ? "\(done) done" : "")
    }
}

// The exercise open: the bar loaded for its next set, and one row per set
struct ExerciseCard: View {
    let exercise: WorkExercise
    let draft: Draft
    let place: Int
    var hasHandle = false // room for it in the corner
    let change: ((inout WorkExercise) -> Void) -> Void
    let tick: (Int) -> Void
    let remove: () -> Void
    let askToRemove: () -> Void
    let swap: (LibraryExercise?) -> Void // nil: to pick from the whole library

    @Environment(Workouts.self) private var workouts
    @State private var removed: Removed?
    @State private var noting = false
    @State private var open: Open?

    private enum Open: Identifiable { case more, rest, howTo, plates, swap; var id: Self { self } }
    private struct Removed: Equatable { var at: Int, label: String, set: WorkSet, last: LastSet? }

    private var unit: WeightUnit { draft.unit }
    private var next: Int? { exercise.sets.firstIndex { !$0.done } }
    // The set the bar is loaded for: the next, or the last once all are ticked
    private var onBar: String { exercise.filled(next ?? exercise.sets.count - 1, unit).weight }
    private var side: [Double] { plates(for: Double(onBar) ?? 0, unit, chosen: exercise.plates) }
    private var inLibrary: LibraryExercise? { workouts.library.first { $0.id == exercise.exerciseId } }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                Text(verbatim: exercise.name).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink)
                    .frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
                menu
            }
            .padding(.trailing, hasHandle ? 36 : 0)
            // Kept while it's on (laid out like last time), so it can still be turned off
            if exercise.unilateral || Training.isOneSided(exercise.name) { sides }
            if exercise.equipment == "barbell" { bar }
            if exercise.isBodyweight {
                if let kg = draft.bodyKg {
                    Text("\(plain(unit.from(kg: kg))) \(unit.rawValue) body weight. Added weight goes in +\(unit.rawValue).")
                        .archivo(14).foregroundStyle(Color.quiet)
                } else {
                    BodyWeightAsk(unit: unit)
                }
            }
            if let today = exercise.suggestion(unit) {
                let weight = "\(plain(unit.from(kg: today.topKg))) \(unit.rawValue)"
                Text(today.up ? "Try \(weight) today: you hit every rep last time." : "Stay at \(weight) today, and aim to hit every rep.")
                    .archivo(15).foregroundStyle(Color.ink)
            }
            sets
            if let best = exercise.sets.last(where: { $0.done && $0.pr }) {
                Text(best.exactKg(unit) == 0
                    ? "New best: \(best.reps) reps" : "New best: \(exercise.isBodyweight ? "+" : "")\(best.weight) \(unit.rawValue) for \(best.reps)")
                    .archivo(13, weight: 600).foregroundStyle(Color.redText)
                    .padding(.horizontal, 12).padding(.vertical, 6).background(Color.plateRed.opacity(0.16), in: .capsule)
            }
            if noting || !exercise.notes.isEmpty {
                CleanField(value: exercise.notes, prompt: Text("Add a note").foregroundStyle(Color.quiet), axis: .vertical) { String($0.prefix(500)) } set: { text in change { $0.notes = text } }
                    .archivo(15).foregroundStyle(Color.ink).padding(12).box(wrong: false, focused: false)
                    .accessibilityLabel("Notes on \(exercise.name)")
            }
            Button("+ Add set") { change { $0.addSet() } }.buttonStyle(DashedButton())
        }
        .padding(16).panel()
        .task(id: removed) {
            guard removed != nil else { return }
            try? await Task.sleep(for: .seconds(5))
            if !Task.isCancelled { removed = nil }
        }
    }

    private var menu: some View {
        Button { open = .more } label: {
            Image(systemName: "ellipsis").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.quiet)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .accessibilityLabel("More for \(exercise.name)")
        .sheet(item: $open) { sheet in
            switch sheet {
            case .more: MenuSheet(title: exercise.name, actions: actions)
            case .rest: restSheet
            case .howTo: if let inLibrary { HowToSheet(exercise: inLibrary) }
            case .plates:
                // Every set ticked: only a look, as a ticked set's weight is locked
                PlateSheet(weight: onBar, side: side, unit: unit, use: next.map { j in
                    { weight, side in change { $0.sets[j].weight = plain(weight); $0.plates = side } }
                })
            case .swap:
                MenuSheet(
                    title: String(localized: "Swap \(exercise.name)"),
                    actions: Training.standIns(for: exercise, in: workouts.library).map { other in MenuAction(label: other.name) { swap(other) } }
                        + [MenuAction(label: String(localized: "Pick another")) { swap(nil) }]) {
                    Text("For this workout only.").archivo(14).foregroundStyle(Color.quiet)
                }
            }
        }
    }

    private var actions: [MenuAction] {
        let own = Settings.ownRest(exercise.exerciseId), last = place + 1 == draft.exercises.count
        let hasNote = noting || !exercise.notes.isEmpty
        let warmups = exercise.warmups(unit)
        var list: [MenuAction] = []
        if inLibrary?.howTo == true {
            list.append(MenuAction(label: String(localized: "How to"), hint: workouts.plus ? nil : String(localized: "Plus")) { open = .howTo })
        }
        if !draft.past { // one typed in afterwards has no rests to time
            list.append(MenuAction(label: String(localized: "Rest between sets"), hint: clock(TimeInterval(own > 0 ? own : Settings.rest))) { open = .rest })
        }
        if exercise.equipment == "barbell" { list.append(MenuAction(label: String(localized: "Plates")) { open = .plates }) }
        if !warmups.isEmpty {
            list.append(MenuAction(label: String(localized: "Add warm-up sets")) {
                removed = nil // new rows before its place would put it back in the wrong one
                change { $0.addWarmups(warmups) }
            })
        }
        list.append(
            MenuAction(label: hasNote ? String(localized: "Remove note") : String(localized: "Add a note")) {
                noting = !hasNote
                if hasNote { change { $0.notes = "" } }
            })
        if !last {
            list.append(MenuAction(label: exercise.withNext ? String(localized: "Split superset") : String(localized: "Superset with next")) {
                change { $0.withNext.toggle() }
            })
        }
        if place > 0 { list.append(MenuAction(label: String(localized: "Move up")) { workouts.change { $0.exercises.move(place, by: -1) } }) }
        if !last { list.append(MenuAction(label: String(localized: "Move down")) { workouts.change { $0.exercises.move(place, by: 1) } }) }
        if !exercise.isStarted {
            list.append(MenuAction(label: String(localized: "Swap exercise")) {
                if Training.standIns(for: exercise, in: workouts.library).isEmpty { swap(nil) } else { open = .swap }
            })
        }
        return list + [MenuAction(label: String(localized: "Remove exercise"), danger: true, run: remove)]
    }

    private var restSheet: some View {
        let own = Settings.ownRest(exercise.exerciseId)
        return MenuSheet(title: String(localized: "Rest between sets"), actions: ([0] + Settings.restChoices).map { seconds in
            MenuAction(label: seconds == 0 ? String(localized: "Usual (\(clock(TimeInterval(Settings.rest))))") : clock(TimeInterval(seconds)), picked: seconds == own) {
                Settings.setOwnRest(exercise.exerciseId, seconds)
            }
        }) {
            Text(verbatim: exercise.name).archivo(15).foregroundStyle(Color.quiet)
        }
    }

    // A left and a right row for each set. Not to change once one is ticked
    private var sides: some View {
        Button {
            removed = nil // the set it would put back is in the old layout
            change { $0.setUnilateral(!$0.unilateral) }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: exercise.unilateral ? "checkmark.square.fill" : "square").font(.system(size: 20)).foregroundStyle(exercise.unilateral ? Color.ink : Color.quiet)
                Text("Unilateral").archivo(15).foregroundStyle(Color.ink)
            }
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain).padding(.vertical, -8).disabled(exercise.isStarted).opacity(exercise.isStarted ? 0.5 : 1)
        .accessibilityAddTraits(exercise.unilateral ? .isSelected : [])
    }

    // A tap anywhere on it changes the plates
    private var bar: some View {
        Button { open = .plates } label: {
            VStack(alignment: .leading, spacing: 4) {
                Barbell(side: side, unit: unit).padding(.horizontal, -16)
                HStack {
                    Group {
                        if !side.isEmpty {
                            Text("Each side \(side.map(plain).joined(separator: " + "))")
                        } else {
                            Text((Double(onBar) ?? 0) > 0 ? "Just the bar" : "Type a weight to see the plates")
                        }
                    }
                    .archivo(13).foregroundStyle(Color.quiet)
                    Spacer()
                    Text("Change plates").archivo(13, weight: 600).foregroundStyle(Color.ink)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    // MARK: The sets

    private var sets: some View {
        let rir = Settings.showsRir
        return VStack(spacing: 4) {
            HStack(spacing: 4) {
                Text("Set").frame(width: 32)
                Text("Previous").frame(width: rir ? 52 : 60)
                Text(verbatim: (exercise.isBodyweight ? "+" : "") + unit.rawValue).frame(maxWidth: .infinity)
                Text("Reps").frame(maxWidth: .infinity)
                if rir { Text("RIR").frame(width: 36) }
                Color.clear.frame(width: rir ? 80 : 92, height: 1)
            }
            .archivo(12, weight: 500).foregroundStyle(Color.quiet).lineLimit(1).minimumScaleFactor(0.7).accessibilityHidden(true)
            ForEach(Array(exercise.sets.enumerated()), id: \.element.id) { j, set in
                if removed?.at == j { undoRow }
                SetRow(
                    exercise: exercise, j: j, unit: unit, rir: rir, isNext: !draft.past && j == next,
                    change: { edit in change { if $0.sets.indices.contains(j) { edit(&$0.sets[j]) } } }, tick: { tick(j) },
                    remove: { exercise.sets.count > 1 ? takeOut(j) : askToRemove() })
            }
            if removed?.at == exercise.sets.count { undoRow }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge) // six columns: larger text would leave no room for the numbers
    }

    private func takeOut(_ j: Int) {
        removed = Removed(at: j, label: exercise.label(j), set: exercise.sets[j], last: exercise.previous(j))
        change { _ = $0.removeSet(j) }
    }

    // In its place for 5 seconds, with Undo where the × was
    @ViewBuilder private var undoRow: some View {
        if let removed {
            HStack {
                Text("Set \(removed.label) removed").archivo(14).foregroundStyle(Color.quiet)
                Spacer()
                Button("Undo") {
                    change { $0.putBack(removed.set, removed.last, at: removed.at) }
                    self.removed = nil
                }
                .buttonStyle(PillButton())
            }
            .padding(.leading, 8)
        }
    }
}

private struct SetRow: View {
    let exercise: WorkExercise
    let j: Int
    let unit: WeightUnit
    let rir: Bool // has a box for reps in reserve
    let isNext: Bool
    let change: ((inout WorkSet) -> Void) -> Void
    let tick: () -> Void
    let remove: () -> Void

    private enum Box { case weight, reps, rir }
    @FocusState private var focus: Box?
    @State private var picking = false // the set's type is being picked

    var body: some View {
        let set = exercise.sets[j], ready = exercise.filled(j, unit, rir: rir), label = exercise.label(j)
        HStack(spacing: 4) {
            Button { picking = true } label: {
                Text(verbatim: label).archivo(16, weight: 700, width: 75).foregroundStyle(set.type == .warmup ? Color.quiet : Color.ink)
                    .frame(width: 32, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityLabel("Set \(label). Change type")
            .sheet(isPresented: $picking) {
                let types: [(SetType?, String)] = [(nil, String(localized: "Normal set"))] + SetType.allCases.map { ($0, $0.name) }
                MenuSheet(title: String(localized: "Set \(label)"), actions: types.map { type, name in
                    MenuAction(label: name, hint: type?.letter, picked: type == set.type) { change { $0.type = type } }
                })
            }
            let last = lastTime(exercise.previous(j), exercise, unit)
            Text(verbatim: last ?? "–")
                .archivo(14, width: 75).foregroundStyle(Color.quiet).lineLimit(1).minimumScaleFactor(0.6).frame(width: rir ? 52 : 60)
                .accessibilityLabel(last.map { "Last time \($0)" } ?? "No last time")
            number(set.weight, hint: ready.weight, .weight, "Set \(label) weight in \(unit.rawValue)", clean: cleanWeight) { text in
                change { $0.weight = text }
            }
            number(set.reps, hint: ready.reps, .reps, "Set \(label) reps", clean: { $0.allSatisfy { "0123456789".contains($0) } ? $0 : nil }) { text in
                change { $0.reps = text }
            }
            if rir {
                number(set.rir, hint: set.type == .warmup ? "" : ready.rir, .rir, "Set \(label) reps in reserve", clean: { $0.isEmpty || $0 == "10" || $0.wholeMatch(of: /[0-9]/) != nil ? $0 : nil }) { text in
                    change { $0.rir = text }
                }
                .frame(width: 36)
            }
            Button(action: tick) {
                Image(systemName: "checkmark").font(.system(size: 16, weight: .bold)).foregroundStyle(set.done ? Color.white : Color.quiet)
                    .frame(width: 44, height: 44)
                    .background(set.done ? Color.plateRed : Color.clear, in: .rect(cornerRadius: 10))
                    .overlay { if !set.done { RoundedRectangle(cornerRadius: 10).strokeBorder(Color.fieldEdge) } }
                    .animation(nil, value: set.done).bounces(set.done).contentShape(.rect)
            }
            .buttonStyle(.plain)
            // Nothing to log until there's a weight and at least 1 rep
            .disabled(!set.done && !ready.isValid(unit)).opacity(!set.done && !ready.isValid(unit) ? 0.4 : 1)
            .accessibilityLabel("Set \(label) done").accessibilityAddTraits(set.done ? .isSelected : [])
            Button(action: remove) {
                Image(systemName: "xmark").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.quiet).frame(width: rir ? 32 : 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).accessibilityLabel("Remove set \(label)")
        }
        .padding(.vertical, 4)
        .background(set.done ? Color.plateRed.opacity(set.pr ? 0.32 : 0.2) : isNext ? Color.ink.opacity(0.07) : Color.clear, in: .rect(cornerRadius: 12))
        // Leaving a box drops a decimal point with nothing after it
        .onChange(of: focus) { old, _ in
            if old == .weight, set.weight.hasSuffix(".") { change { $0.weight.removeLast() } }
        }
        if let wrong = wrong(set) {
            Text(wrong).archivo(13).foregroundStyle(Color.wrong).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 8)
        }
    }

    private func wrong(_ set: WorkSet) -> LocalizedStringKey? {
        let max = unit.from(kg: 1000)
        if let weight = Double(set.weight), weight > max { return "Weight must be 0 to \(plain(max)) \(unit.rawValue)." }
        if !set.reps.isEmpty, !(1...1000).contains(Int(set.reps) ?? 0) { return "Reps must be 1 to 1,000." }
        return nil
    }

    @ViewBuilder private func number(_ value: String, hint: String, _ box: Box, _ label: LocalizedStringKey, clean: @escaping (String) -> String?, set: @escaping (String) -> Void) -> some View {
        let done = exercise.sets[j].done
        let mark = Locale.current.decimalSeparator ?? "."
        if done {
            Text(verbatim: value.replacingOccurrences(of: ".", with: mark)).archivo(16, weight: 700, width: 75).foregroundStyle(Color.ink)
                .frame(maxWidth: .infinity, minHeight: 44).accessibilityLabel(label).accessibilityValue(value)
        } else {
            CleanField(
                value: value.replacingOccurrences(of: ".", with: mark),
                prompt: Text(verbatim: hint.replacingOccurrences(of: ".", with: mark)).foregroundStyle(Color.quiet),
                clean: { clean($0)?.replacingOccurrences(of: ".", with: mark) }, set: { set($0.replacingOccurrences(of: mark, with: ".")) })
                .keyboardType(box == .weight ? .decimalPad : .numberPad).multilineTextAlignment(.center).focused($focus, equals: box)
                .archivo(16, weight: 700, width: 75).foregroundStyle(Color.ink)
                .frame(maxWidth: .infinity, minHeight: 44).contentShape(.rect).onTapGesture { focus = box }
                .box(wrong: false, focused: focus == box)
                .accessibilityLabel(label)
        }
    }
}

// One end of a loaded bar, its plates in the colours of a competition set. Hidden from VoiceOver: the
// line under it says the same
struct Barbell: View {
    let side: [Double]
    let unit: WeightUnit
    var take: ((Int) -> Void)? // takes plate i off

    private static let looks: [WeightUnit: [Double: (width: CGFloat, height: CGFloat, colour: UInt32, dark: Bool)]] = [
        .kg: [25: (34, 132, 0xD9302B, false), 20: (31, 132, 0x2F6FDB, false), 15: (27, 116, 0xF0C419, true), 10: (23, 98, 0x23824A, false),
              5: (20, 74, 0xF4F4F2, true), 2.5: (12, 56, 0xA3A29D, true), 1.25: (10, 44, 0xA3A29D, true)],
        .lb: [45: (34, 132, 0x2F6FDB, false), 35: (30, 116, 0xF0C419, true), 25: (27, 98, 0x23824A, false), 10: (22, 74, 0xF4F4F2, true),
              5: (12, 56, 0xA3A29D, true), 2.5: (10, 44, 0xA3A29D, true)],
    ]

    var body: some View {
        HStack(spacing: 0) {
            metal(0xD9DADC, 0x77797F).frame(minWidth: 24, maxWidth: .infinity).frame(height: 9)
            metal(0xE8E9EB, 0x84868C).frame(width: 11, height: 32).clipShape(.rect(cornerRadius: 2))
            ForEach(side.indices, id: \.self) { i in
                if let look = Self.looks[unit]?[side[i]] {
                    RoundedRectangle(cornerRadius: 6).fill(Color(light: look.colour, dark: look.colour))
                        .overlay { RoundedRectangle(cornerRadius: 6).strokeBorder(.black.opacity(0.15)) }
                        .overlay {
                            if look.width >= 20 {
                                Text(verbatim: plain(side[i])).font(.custom("Archivo", fixedSize: 13).weight(.heavy))
                                    .foregroundStyle(look.dark ? Color(light: 0x18191B, dark: 0x18191B) : .white).minimumScaleFactor(0.5).lineLimit(1)
                            }
                        }
                        // A very heavy bar's plates get thinner, to fit
                        .frame(minWidth: 4, idealWidth: look.width, maxWidth: look.width).frame(height: look.height).padding(.horizontal, 1)
                        .onTapGesture { take?(i) }.allowsHitTesting(take != nil)
                }
            }
            metal(0xE0E1E3, 0x84868C).frame(width: 58, height: 18).clipShape(.rect(bottomTrailingRadius: 4, topTrailingRadius: 4))
        }
        .frame(height: 140).accessibilityHidden(take == nil)
    }

    private func metal(_ top: UInt32, _ bottom: UInt32) -> LinearGradient {
        LinearGradient(colors: [Color(light: top, dark: top), Color(light: bottom, dark: bottom)], startPoint: .top, endPoint: .bottom)
    }
}

// No weigh-in yet: asks for the member's body weight, which is saved as today's
private struct BodyWeightAsk: View {
    let unit: WeightUnit
    @Environment(Workouts.self) private var workouts
    @State private var weight = ""
    @State private var saving = false
    @State private var message = ""

    var body: some View {
        let check = bodyWeightCheck(weight, unit)
        HStack(alignment: .bottom, spacing: 8) {
            FormBox(label: String(localized: "Your body weight (\(unit.rawValue))"), value: weight, kind: .decimal, check: check) { weight = $0 }
            Button(saving ? "Saving…" : "Save") {
                guard let kg = Double(weight).map(unit.toKg) else { return }
                saving = true
                message = ""
                Task {
                    do { try await workouts.saveBodyWeight(kg) } catch { message = error.localizedDescription }
                    saving = false
                }
            }
            .buttonStyle(PillButton()).disabled(saving || weight.isEmpty || check.error != nil)
        }
        if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
    }
}
