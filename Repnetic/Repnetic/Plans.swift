import SwiftUI

// Ready-made plans: a goal, how many days, a split where two fit those days, and gym or bodyweight only. Then the
// plan's exercises can be swapped, changed or taken out, and its routines added in one tap
struct PlansSheet: View {
    private struct Swapping: Identifiable { var routine: Int, row: RoutineRow; var id: UUID { row.id } }

    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @State private var goal = "muscle"
    @State private var days = "2"
    @State private var split = ""
    @State private var equipment = "gym"
    @State private var plan: [PlannedRoutine] = []
    @State private var swapping: Swapping?
    @State private var adding = false
    @State private var message = ""

    private var splits: [Training.Choice] { Training.shared.days.first { $0.id == days }?.splits ?? [] }
    // Another number of days keeps the split if it fits them too
    private var splitNow: String { splits.contains { $0.id == split } ? split : splits.first?.id ?? "" }
    private var routines: [PlannedRoutine] { plan.filter { !$0.rows.isEmpty } }
    private var fits: Bool { routines.count <= workouts.routinesLeft }

    var body: some View {
        TallSheet {
            SheetTitle(text: String(localized: "Ready-made plans"), about: "Pick your goal, how often you train, and where. Tap an exercise to swap it for a substitute.")
            labelled("Goal") { Segmented(options: Training.shared.goals.map { ($0.id, named($0.name)) }, picked: goal) { goal = $0 } }
            labelled("Days a week") { Segmented(options: Training.shared.days.map { ($0.id, named($0.name)) }, picked: days) { days = $0 } }
            if splits.count > 1 { labelled("Split") { Segmented(options: splits.map { ($0.id, named($0.name)) }, picked: splitNow) { split = $0 } } }
            labelled("Equipment") { Segmented(options: Training.shared.equipment.map { ($0.id, named($0.name)) }, picked: equipment) { equipment = $0 } }
            if workouts.library.isEmpty, message.isEmpty { ProgressView().frame(maxWidth: .infinity).padding(24) }
            ForEach(plan.indices, id: \.self) { r in if !plan[r].rows.isEmpty { section(r) } }
            if !fits, !routines.isEmpty {
                Text("This plan adds \(routines.count) routines, and free members keep \(Routine.free): delete \(routines.count - workouts.routinesLeft) of yours first, or get Plus.")
                    .archivo(14).foregroundStyle(Color.quiet)
            }
        } foot: {
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true)).frame(maxWidth: 110)
                Button(adding ? "Adding…" : routines.count == 1 ? "Add this routine" : "Add these \(routines.count) routines", action: add)
                    .buttonStyle(MainButton()).disabled(adding || routines.isEmpty || !fits || !routines.allSatisfy { $0.rows.allSatisfy { $0.isValid(.kg) } })
            }
        }
        .interactiveDismissDisabled(adding)
        .task { do { try await workouts.loadLibrary() } catch { message = error.localizedDescription } }
        // Another choice starts that plan afresh
        .onChange(of: [goal, splitNow, equipment, workouts.library.isEmpty ? "" : "ready"], initial: true) {
            plan = Training.plan(goal: goal, split: splitNow, equipment: equipment, library: workouts.library)
        }
        .sheet(item: $swapping) { now in
            MenuSheet(title: String(localized: "Swap exercise"), actions: now.row.options.map { other in
                MenuAction(label: other.name, picked: other.id == now.row.exerciseId) {
                    change(now.routine, now.row.id) { ($0.exerciseId, $0.name) = (other.id, other.name) }
                }
            })
        }
    }

    private func change(_ r: Int, _ id: UUID, _ edit: (inout RoutineRow) -> Void) {
        if plan.indices.contains(r), let i = plan[r].rows.firstIndex(where: { $0.id == id }) { edit(&plan[r].rows[i]) }
    }

    private func section(_ r: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: plan[r].name).archivo(16, weight: 700).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Spacer()
                Text("Sets × reps").archivo(13).foregroundStyle(Color.quiet).accessibilityHidden(true)
            }
            .padding(.trailing, 46).padding(.top, 8)
            ForEach(plan[r].rows) { row in
                HStack(spacing: 6) {
                    Button { swapping = Swapping(routine: r, row: row) } label: {
                        HStack(spacing: 6) {
                            Text(verbatim: row.name).archivo(15).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                            Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.quiet)
                        }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect)
                    }
                    .buttonStyle(.plain).accessibilityLabel("\(row.name), or a substitute")
                    NumberBox(label: String(localized: "named-sets", defaultValue: "\(row.name) sets"), value: row.sets, most: 2, wrong: row.setsCheck.error != nil) { text in change(r, row.id) { $0.sets = text } }.frame(width: 44)
                    Text(verbatim: "×").archivo(15).foregroundStyle(Color.quiet).accessibilityHidden(true)
                    NumberBox(label: String(localized: "named-reps", defaultValue: "\(row.name) reps"), value: row.reps, wrong: row.repsCheck.error != nil) { text in change(r, row.id) { $0.reps = text } }.frame(width: 44)
                    Button { plan[r].rows.removeAll { $0.id == row.id } } label: {
                        Image(systemName: "xmark").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.quiet).frame(width: 40, height: 44).contentShape(.rect)
                    }
                    .buttonStyle(.plain).padding(.trailing, -8).accessibilityLabel("Remove \(row.name)")
                }
                .frame(minHeight: 52)
                if let wrong = row.setsCheck.error ?? row.repsCheck.error { Text(verbatim: wrong).archivo(13).foregroundStyle(Color.wrong) }
            }
        }
    }

    private func add() {
        adding = true
        message = ""
        Task {
            defer { adding = false }
            do {
                // Each goes from the list once it's in, so trying again adds only the rest
                try await workouts.addRoutines(routines) { done in plan.removeAll { $0.id == done.id } }
                dismiss()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

extension Workouts {
    // One at a time, in order, so they're listed as the plan shows them
    func addRoutines(_ routines: [PlannedRoutine], added: (PlannedRoutine) -> Void) async throws {
        for routine in routines {
            try await saveRoutine(NewRoutine(name: routine.name, rows: routine.rows, unit: Settings.unit, clientId: routine.clientId))
            added(routine)
        }
    }
}

// Makes a routine, or changes one: a name, then exercises in order, each with its sets and what to aim for
struct RoutineEditor: View {
    // Whose it is, when a PT makes it for a client
    struct ForClient {
        let first: String
        let save: (NewRoutine, Int?) async throws -> Void
        let delete: (Int) async throws -> Void
    }

    let routine: Routine?
    private let client: ForClient?
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var rows: [RoutineRow]
    @State private var reorder = Reorder()
    @State private var clientId = newId() // the same if it's sent again
    @State private var picking = false
    @State private var deleting = false
    @State private var tried = false
    @State private var saving = false
    @State private var message = ""
    private let unit = Settings.unit
    private let opened: [RoutineRow]

    init(routine: Routine?, client: ForClient? = nil) {
        (self.routine, self.client) = (routine, client)
        opened = routine.map { RoutineRow.rows($0, Settings.unit) } ?? []
        _name = State(initialValue: routine?.name ?? "")
        _rows = State(initialValue: opened)
    }

    private var nameCheck: Check {
        Check(error: name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? String(localized: "Enter a name for the routine.") : nil)
    }

    var body: some View {
        ScrollViewReader { scroll in sheet(scroll) }
    }

    private func sheet(_ scroll: ScrollViewProxy) -> some View {
        TallSheet {
            SheetTitle(text: routine != nil ? String(localized: "Edit routine") : client.map { String(localized: "New routine for \($0.first)") } ?? String(localized: "New routine"))
            FormBox(label: String(localized: "Name"), value: name, kind: .text(200), prompt: String(localized: "Push day"), check: nameCheck, tried: tried) { name = $0 }
            ReorderList(reorder: reorder, ids: rows.map(\.id)) {
                ForEach(Array(rows.enumerated()), id: \.element.id) { i, row in
                    VStack(spacing: 0) {
                        item(i, row)
                        if i + 1 < rows.count, reorder.held == nil { link(row) }
                    }
                    .overlay(alignment: .topTrailing) {
                        if rows.count > 1 {
                            DragHandle(item: row, name: row.name, list: rows, reorder: reorder) { i, by in rows.move(i, by: by) } land: { at in
                                rows.land(row.id, at: at)
                                Task { withAnimation(.move) { scroll.scrollTo(row.id) } } // the rows open again, so it may be off the screen
                            }
                            .padding(.top, reorder.held == nil ? 0 : 2).padding(.trailing, reorder.held == nil ? 32 : 4)
                        }
                    }
                    .reorderable(i, reorder).id(row.id)
                }
            }
            Button("Add exercise") { picking = true }.buttonStyle(MainButton(outline: true))
            suggestions
            if routine != nil { Button("Delete routine") { deleting = true }.buttonStyle(TextButton()).frame(maxWidth: .infinity) }
        } foot: {
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                Button(saving ? "Saving…" : routine == nil ? "Save routine" : "Save changes", action: save).buttonStyle(MainButton()).disabled(saving)
            }
        }
        .interactiveDismissDisabled(saving || name != routine?.name ?? "" || rows.map(\.exerciseId) != opened.map(\.exerciseId))
        .task { try? await workouts.loadLibrary() } // for the suggestions, which it works without
        .sheet(isPresented: $picking) {
            ExercisePicker(title: String(localized: "Add exercise"), add: "Add to routine", sharedOnly: client != nil) { exercise in
                picking = false
                add(exercise)
            }
        }
        .confirm(
            "Delete \(routine?.name ?? "")?", isPresented: $deleting,
            message: client.map { "It goes from \($0.first)’s routines. Workouts done from it stay in their history." } ?? "The routine goes; workouts you did from it stay in your history.",
            yes: "Delete") {
                run { if let routine { try await (client?.delete ?? workouts.deleteRoutine)(routine.id) } }
            }
    }

    private func add(_ exercise: LibraryExercise) {
        message = ""
        withAnimation(.move) { rows.append(RoutineRow(exerciseId: exercise.id, name: exercise.name)) }
    }

    private func change(_ id: UUID, _ edit: (inout RoutineRow) -> Void) {
        if let i = rows.firstIndex(where: { $0.id == id }) { edit(&rows[i]) }
    }

    @ViewBuilder private func item(_ i: Int, _ row: RoutineRow) -> some View {
        if reorder.held == nil {
            boxes(row)
        } else {
            ClosedRow(name: row.name, tied: rows.groups.contains { $0.contains(i) && $0.count > 1 }).padding(.leading, 16).padding(.trailing, 52)
        }
    }

    private func boxes(_ row: RoutineRow) -> some View {
        let any = String(localized: "any"), wrong = [row.setsCheck, row.repsCheck, row.weightCheck(unit), row.rirCheck].compactMap(\.error).first
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 0) {
                Text(verbatim: row.name).archivo(16, weight: 600).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.trailing, rows.count > 1 ? 44 : 0) // the handle's
                Button {
                    if let i = rows.firstIndex(where: { $0.id == row.id }) { withAnimation(.move) { rows.take(out: i) } }
                } label: {
                    Image(systemName: "xmark").font(.system(size: 13, weight: .medium)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                }
                .buttonStyle(.plain).padding(.trailing, -12).accessibilityLabel("Remove \(row.name)")
            }
            HStack(spacing: 8) {
                box("Sets") { NumberBox(label: String(localized: "named-sets", defaultValue: "\(row.name) sets"), value: row.sets, most: 2, wrong: row.setsCheck.error != nil) { text in change(row.id) { $0.sets = text } } }
                box("Reps") { NumberBox(label: String(localized: "named-reps", defaultValue: "\(row.name) reps"), value: row.reps, hint: any, wrong: row.repsCheck.error != nil) { text in change(row.id) { $0.reps = text } } }
                box(LocalizedStringKey(unit.rawValue)) {
                    NumberBox(label: String(localized: "\(row.name) weight in \(unit.rawValue)"), value: row.weight, hint: any, decimal: true, wrong: row.weightCheck(unit).error != nil) { text in
                        change(row.id) { if $0.weight != text { ($0.weight, $0.kg) = (text, nil) } }
                    }
                }
                if Settings.showsRir {
                    box("RIR") { NumberBox(label: String(localized: "\(row.name) reps in reserve"), value: row.rir, hint: any, most: 2, wrong: row.rirCheck.error != nil) { text in change(row.id) { $0.rir = text } } }
                }
            }
            if let wrong { Text(verbatim: wrong).archivo(13).foregroundStyle(Color.wrong) }
        }
        .padding(.bottom, 8)
    }

    private func box(_ label: LocalizedStringKey, @ViewBuilder _ box: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).archivo(12, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
            box()
        }
    }

    // Between two exercises: whether they're done as a superset
    private func link(_ row: RoutineRow) -> some View {
        HStack(spacing: 12) {
            Color.cardEdge.frame(height: 1)
            Button { change(row.id) { $0.withNext.toggle() } } label: {
                Text(row.withNext ? "Superset" : "Make superset").archivo(13, weight: 600).foregroundStyle(row.withNext ? Color.onInk : Color.quiet)
                    .padding(.horizontal, 14).frame(minHeight: 32).background(row.withNext ? Color.ink : Color.clear, in: .capsule)
                    .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).fixedSize().accessibilityAddTraits(row.withNext ? .isSelected : [])
            Color.cardEdge.frame(height: 1)
        }
    }

    @ViewBuilder private var suggestions: some View {
        let (day, found) = Suggestions.find(rows.map(\.exerciseId), library: client == nil ? workouts.library : workouts.library.filter { $0.mine != true }, name: name)
        if let day, !found.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                Text(Self.suggested[day] ?? "Suggested next").archivo(14, weight: 500).foregroundStyle(Color.quiet).padding(.bottom, 4).accessibilityAddTraits(.isHeader)
                ForEach(found, id: \.exercise.id) { exercise, why in
                    HStack(spacing: 12) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: exercise.name).archivo(16).foregroundStyle(Color.ink)
                            Text(verbatim: named(why)).archivo(13).foregroundStyle(Color.quiet)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        Button("+ Add") { add(exercise) }.buttonStyle(PillButton()).accessibilityLabel("Add \(exercise.name), for \(why)")
                    }
                    .padding(.vertical, 10).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
                }
            }
        }
    }

    private static let suggested: [String: LocalizedStringKey] = [
        "push": "Suggested for a push day", "pull": "Suggested for a pull day", "leg": "Suggested for a leg day",
        "upper": "Suggested for an upper body day", "lower": "Suggested for a lower body day", "full body": "Suggested for a full body day",
    ]

    private func save() {
        tried = true
        message = ""
        guard nameCheck.error == nil, rows.allSatisfy({ $0.isValid(unit) }) else { return }
        guard !rows.isEmpty else { return message = String(localized: "Add at least one exercise.") }
        let new = NewRoutine(name: name, rows: rows, unit: unit, clientId: routine == nil ? clientId : nil)
        run { if let client { try await client.save(new, routine?.id) } else { try await workouts.saveRoutine(new, id: routine?.id) } }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        saving = true
        message = ""
        Task {
            defer { saving = false }
            do {
                try await work()
                dismiss()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}
