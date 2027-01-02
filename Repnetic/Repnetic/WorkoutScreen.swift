import SwiftUI

struct WorkoutScreen: View {
    @Environment(Workouts.self) private var workouts

    var body: some View {
        if let draft = workouts.current { ActiveWorkout().id(draft.clientId) } else { StartScreen() }
    }
}

// No workout in progress: an empty one, one done earlier, a routine, and the last few done
private struct StartScreen: View {
    private enum Open: Identifiable {
        case plans, new, edit(Routine), past(Int)
        var id: String {
            switch self {
            case .plans: "plans"
            case .new: "new"
            case .edit(let routine): "edit-\(routine.id)"
            case .past(let id): "past-\(id)"
            }
        }
    }

    @Environment(Workouts.self) private var workouts
    @State private var starting: Int?
    @State private var open: Open?
    @State private var message = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Workout").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                HStack(spacing: 20) {
                    Button { workouts.start() } label: { Label("Start workout", systemImage: "play.fill") }.buttonStyle(PillButton(look: .red)).layoutPriority(1)
                    Button("Log a past workout") { workouts.logPast() }.buttonStyle(TextButton(quiet: true))
                }
                .disabled(starting != nil)
                if !workouts.sync.note.isEmpty { Text(verbatim: workouts.sync.note).archivo(14).foregroundStyle(Color.quiet) }
                routines
                if let recent = workouts.history?.prefix(5), !recent.isEmpty { past(Array(recent)) }
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .refreshable { await load() }
        .task { await load() }
        .sheet(item: $open) { sheet in
            switch sheet {
            case .plans: PlansSheet()
            case .new: RoutineEditor(routine: nil)
            case .edit(let routine): RoutineEditor(routine: routine)
            case .past(let id): PastSheet(id: id, from: .workout) { open = nil }
            }
        }
    }

    private func load() async {
        do {
            try await workouts.loadLists()
            message = ""
        } catch {
            // Leaving the screen stops the load, which isn't a fault
            if !Task.isCancelled { message = error.localizedDescription }
        }
    }

    private var routines: some View {
        let isFull = workouts.routinesLeft == 0
        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    sectionTitle("Routines")
                    Text("Your own workout plans, started in one tap.").archivo(13).foregroundStyle(Color.quiet)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !isFull, workouts.routines != nil { Button("New routine") { open = .new }.buttonStyle(PillButton()) }
            }
            if !message.isEmpty { Text(message).archivo(14).foregroundStyle(Color.wrong).padding(.top, 12) }
            if let routines = workouts.routines {
                if routines.isEmpty {
                    Text("None yet. Make one here, or open a past workout and save it as one.").archivo(14).foregroundStyle(Color.quiet).padding(.top, 16)
                }
                ForEach(routines) { routine in
                    divider
                    row(routine)
                }
                if isFull { PlusNote(feature: String(localized: "Keeping more than \(Routine.free) routines")).padding(.top, 16) }
                Button("+ Ready-made plans") { open = .plans }.buttonStyle(DashedButton()).padding(.top, 16)
            } else if message.isEmpty {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 20)
            }
        }
        .padding(20).panel()
    }

    private func row(_ routine: Routine) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: routine.name).archivo(16).foregroundStyle(Color.ink)
                Text(verbatim: routine.exercises.isEmpty
                    ? String(localized: "Its exercises were deleted.") : routine.exercises.map(\.name).joined(separator: ", "))
                    .archivo(13).foregroundStyle(Color.quiet)
                if routine.fromPt { Text("From your PT").archivo(13).foregroundStyle(Color.quiet) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button("Edit") { open = .edit(routine) }.buttonStyle(TextButton(quiet: true)).accessibilityLabel("Edit \(routine.name)")
            Button(starting == routine.id ? "Starting…" : "Start") {
                starting = routine.id
                Task {
                    await workouts.start(routine)
                    starting = nil
                }
            }
            .buttonStyle(PillButton(look: .tint)).disabled(starting != nil || routine.exercises.isEmpty)
            .accessibilityLabel("Start \(routine.name)")
        }
    }

    private func past(_ recent: [PastWorkout]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            sectionTitle("Recent workouts").padding(.bottom, 12)
            ForEach(recent) { workout in PastRow(workout: workout) { open = .past(workout.id) } }
        }
        .padding([.horizontal, .top], 20).padding(.bottom, 8).panel()
    }

    private func sectionTitle(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
    }

    private var divider: some View { Color.cardEdge.frame(height: 1).padding(.vertical, 16) }
}

// The workout in progress, or a saved one open for changes: the exercise being done is open, one row per set; the
// others a row each
private struct ActiveWorkout: View {
    private enum Picking: Identifiable {
        case one, swap(WorkExercise)
        var id: UUID? { if case .swap(let old) = self { old.id } else { nil } }
    }

    @Environment(Workouts.self) private var workouts
    @Environment(Tabs.self) private var go
    @State private var openId: UUID? // the one picked, or the one a tick moved on to
    @State private var picking: Picking?
    @State private var reorder = Reorder()
    @State private var saving = false
    @State private var asking = false
    @State private var removing: (exercise: WorkExercise, lastSet: Bool)? // waiting for a yes
    @State private var message = ""
    @State private var note = ""
    @State private var typing = false // the keyboard is up
    @State private var ticks = 0 // each tick buzzes, a PR harder
    @State private var records = 0

    // Gone for the moment it takes the screen to leave
    private var draft: Draft { workouts.current ?? Draft(name: "", unit: .kg) }
    private var isEdit: Bool { draft.editingId != nil }
    private var openNow: UUID? {
        (draft.exercises.first { $0.id == openId } ?? draft.exercises.first { $0.sets.contains { !$0.done } } ?? draft.exercises.first)?.id
    }

    var body: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    head
                    if draft.past { when }
                    if workouts.phoneFull, !isEdit {
                        Text("Your phone's storage is full, so this workout isn't being saved on it. Keep the app open until you tap Finish.")
                            .archivo(14).foregroundStyle(Color.wrong)
                    }
                    ReorderList(reorder: reorder, ids: draft.exercises.map(\.id), spacing: 16, carded: true) {
                        ForEach(Array(draft.exercises.enumerated()), id: \.element.id) { i, exercise in item(i, exercise, scroll) }
                    }
                    Button("Add exercise") { picking = .one }.buttonStyle(MainButton(outline: true))
                    notes
                    if !message.isEmpty { Text(message).archivo(14).foregroundStyle(Color.wrong).id("message") }
                    if isEdit {
                        HStack(spacing: 8) {
                            Button("Cancel") { leaveEdit() }.buttonStyle(MainButton(outline: true))
                            Button(saving ? "Saving…" : "Save changes") { finish() }.buttonStyle(MainButton())
                        }
                        .disabled(saving)
                    } else {
                        Button("Finish") { finish() }.buttonStyle(MainButton())
                        ConfirmButton("Discard workout", title: "Discard this workout?", body: "Everything logged in it is deleted, on your other devices too.", yes: "Discard") {
                            workouts.discard()
                        }
                        .buttonStyle(TextButton()).frame(maxWidth: .infinity)
                    }
                }
                .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.page)
            .safeAreaInset(edge: .bottom) { bottom }
            .sheet(item: $picking) { why in
                switch why {
                case .one:
                    ExercisePicker(title: String(localized: "Add exercise"), add: "Add to workout") { exercise in
                        picking = nil
                        show(workouts.add(exercise), scroll)
                    }
                case .swap(let old):
                    ExercisePicker(title: String(localized: "Swap \(old.name)"), add: "Swap to this", swapping: old.exerciseId) { exercise in
                        picking = nil
                        if let new = workouts.swap(old.id, for: exercise) { show(new, scroll) }
                    }
                }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
        .sensoryFeedback(.impact(weight: .medium), trigger: ticks)
        .sensoryFeedback(.success, trigger: records)
        .confirm(
            "Finish with unticked sets?", isPresented: $asking,
            message: draft.unticked == 1 ? "1 set has numbers but isn't ticked, so it won't be saved."
                : "\(draft.unticked) sets have numbers but aren't ticked, so they won't be saved.",
            yes: "Finish anyway"
        ) { finish(checked: true) }
        .confirm(
            "Remove \(removing?.exercise.name ?? "")?", isPresented: Binding { removing != nil } set: { if !$0 { removing = nil } },
            message: removing?.lastSet == true ? "This is its only set, so removing it removes the whole exercise from this workout." : "Its ticked sets are removed too.",
            yes: removing?.lastSet == true ? "Remove exercise" : "Remove"
        ) { [removing] in if let removing { takeOut(removing.exercise.id) } }
        .task { try? await workouts.loadLibrary() } // for How to and Swap, which the workout goes on without
        .onAppear { Alerts.shared.showsRest = true }
        .onDisappear { Alerts.shared.showsRest = false }
        .onChange(of: workouts.sync.toast, initial: true) {
            guard !workouts.sync.toast.isEmpty else { return }
            say(workouts.sync.toast)
            workouts.sync.toast = ""
        }
        // A rest: the screen stays on, as a locked phone wouldn't say when it's over
        .task(id: draft.rest?.ends) {
            guard let ends = draft.rest?.ends, ends > .now else { return }
            UIApplication.shared.isIdleTimerDisabled = true
            defer { UIApplication.shared.isIdleTimerDisabled = false }
            try? await Task.sleep(for: .seconds(ends.timeIntervalSinceNow))
            guard !Task.isCancelled else { return }
            records += 1
            say(String(localized: "Rest over. Time for your next set."))
        }
        .task(id: note) {
            guard !note.isEmpty else { return }
            try? await Task.sleep(for: .seconds(4))
            if !Task.isCancelled { note = "" }
        }
    }

    // MARK: Pieces

    private func item(_ i: Int, _ exercise: WorkExercise, _ scroll: ScrollViewProxy) -> some View {
        let isDragging = reorder.held != nil, isOpen = exercise.id == openNow && !isDragging, hasHandle = draft.exercises.count > 1
        return VStack(alignment: .leading, spacing: 8) {
            VStack(spacing: 0) { // not a Group: each of these would get a handle of its own, and the one held be gone
                if isDragging {
                    ClosedRow(name: exercise.name, tied: draft.exercises.groups.contains { $0.contains(i) && $0.count > 1 }).padding(.leading, 16).padding(.trailing, 52)
                } else if isOpen {
                    ExerciseCard(
                        exercise: exercise, draft: draft, place: i, hasHandle: hasHandle,
                        change: { edit in change(exercise.id, edit) }, tick: { tick(exercise.id, $0, scroll) },
                        // Asks first only when it would throw away ticked sets
                        remove: { if exercise.isStarted { removing = (exercise, false) } else { takeOut(exercise.id) } },
                        askToRemove: { removing = (exercise, true) },
                        swap: { other in
                            guard let other else { return picking = .swap(exercise) }
                            if let new = workouts.swap(exercise.id, for: other) { show(new, scroll) }
                        })
                } else {
                    ExerciseRow(exercise: exercise, unit: draft.unit, hasHandle: hasHandle) { show(exercise.id, scroll) }
                }
            }
            .overlay(alignment: .topTrailing) {
                if hasHandle {
                    DragHandle(item: exercise, name: exercise.name, list: draft.exercises, reorder: reorder) { i, by in
                        openId = openNow // moving another past it doesn't close it
                        workouts.change { $0.exercises.move(i, by: by) }
                    } land: { at in
                        openId = openNow
                        workouts.change { $0.exercises.land(exercise.id, at: at) }
                        Task { withAnimation(.move) { scroll.scrollTo(exercise.id) } } // the rows open again, so it may be off the screen
                    }
                    .padding(.top, isDragging ? 2 : isOpen ? 16 : 12).padding(.trailing, 4)
                }
            }
            if exercise.withNext, i + 1 < draft.exercises.count, !isDragging {
                Text("Superset with the one below").archivo(13, weight: 600).foregroundStyle(Color.ink).padding(.horizontal, 16)
            }
        }
        .reorderable(i, reorder).id(exercise.id)
    }

    // Typed in afterwards, or a saved one being changed: when it was and how long, not a clock
    private var when: some View {
        HStack(alignment: .bottom, spacing: 12) {
            labelled("When") {
                DatePicker("When", selection: Binding { draft.startedAt } set: { date in
                    workouts.change { $0.happened(at: date) }
                    Task { await workouts.findBodyWeight() }
                }, in: Date(timeIntervalSince1970: 0)...Date.now)
                .labelsHidden().tint(Color.plateRed).frame(minHeight: 48)
            }
            FormBox(label: String(localized: "Minutes"), value: draft.minutes, kind: .digits(4)) { text in workouts.change { $0.minutes = text } }
        }
    }

    private var head: some View {
        VStack(spacing: 8) {
            HStack(spacing: 16) {
                CleanField(value: draft.name, prompt: Text("Workout name")) { String($0.prefix(200)) } set: { name in workouts.change { $0.name = name } }
                    .accessibilityLabel("Workout name")
                    .archivo(24, weight: 700, width: 75).foregroundStyle(Color.ink).submitLabel(.done)
                    .startsWithThePage()
                if !draft.past {
                    TimelineView(.periodic(from: .now, by: 1)) { now in
                        Text(verbatim: clock(now.date.timeIntervalSince(draft.startedAt)))
                            .archivo(24, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.ink)
                            .accessibilityLabel("Workout time")
                            .accessibilityValue(clock(now.date.timeIntervalSince(draft.startedAt)))
                    }
                }
            }
            let sets = draft.sets, done = sets.filter(\.done).count
            if !draft.past, !sets.isEmpty {
                HStack(spacing: 12) {
                    GeometryReader { size in
                        Capsule().fill(Color.muted).overlay(alignment: .leading) {
                            Capsule().fill(Color.plateRed).frame(width: size.size.width * CGFloat(done) / CGFloat(sets.count))
                        }
                    }
                    .frame(height: 6).accessibilityHidden(true)
                    Text("\(done) of \(sets.count) sets done").archivo(13).foregroundStyle(Color.quiet)
                }
            }
        }
    }

    private var notes: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Notes").archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
            CleanField(value: draft.notes, axis: .vertical) { String($0.prefix(2000)) } set: { text in workouts.change { $0.notes = text } }
                .lineLimit(3...8).archivo(16).foregroundStyle(Color.ink).padding(12).box(wrong: false, focused: false)
                .accessibilityLabel("Notes")
        }
    }

    // The last thing worth saying, and the rest running
    private var bottom: some View {
        VStack(spacing: 8) {
            if !note.isEmpty {
                Text(verbatim: note).archivo(15, weight: 700, width: 75).foregroundStyle(.white).lineLimit(2).multilineTextAlignment(.center)
                    .padding(.horizontal, 20).padding(.vertical, 12).background(Color.plateRed, in: .capsule)
            }
            HStack(spacing: 8) {
                if let rest = draft.rest {
                    TimelineView(.periodic(from: .now, by: 1)) { now in
                        if rest.ends > now.date { RestBar(rest: rest, now: now.date, short: typing) { rest in workouts.change { $0.rest = rest } } }
                    }
                }
                if typing { // number pads have no key that puts them away
                    Spacer()
                    Button { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) } label: {
                        Text("Done").archivo(14, weight: 600).foregroundStyle(Color.onInk).padding(.horizontal, 20).frame(minHeight: 52)
                            .background(Color.ink, in: .capsule).shadow(color: .black.opacity(0.4), radius: 16, y: 8)
                    }
                }
            }
        }
        .padding(.horizontal, 16).padding(.bottom, 8)
    }

    // MARK: Doing it

    private func say(_ text: String) {
        note = text
        AccessibilityNotification.Announcement(text).post()
    }

    private func change(_ id: UUID, _ edit: (inout WorkExercise) -> Void) {
        openId = id // stays open: with its last set ticked it isn't the first with one left
        workouts.change { draft in
            guard let i = draft.exercises.firstIndex(where: { $0.id == id }) else { return }
            edit(&draft.exercises[i])
        }
    }

    private func show(_ id: UUID, _ scroll: ScrollViewProxy) {
        openId = id
        Task { withAnimation(.move) { scroll.scrollTo(id) } } // once it's drawn open
    }

    private func tick(_ id: UUID, _ j: Int, _ scroll: ScrollViewProxy) {
        guard let i = draft.exercises.firstIndex(where: { $0.id == id }) else { return }
        if draft.exercises[i].sets[j].done {
            return change(id) { $0.sets[j].done = false; $0.sets[j].pr = false }
        }
        message = ""
        let exercise = draft.exercises[i], pr = draft.isPR(i, j), unit = draft.unit, now = Date()
        var set = exercise.filled(j, unit, rir: Settings.showsRir)
        set.done = true
        set.doneAt = now
        set.pr = pr
        change(id) { $0.sets[j] = set }
        if pr {
            records += 1
            let what = set.exactKg(unit) == 0 ? String(localized: "\(Int(set.reps) ?? 0) reps") : "\(exercise.isBodyweight ? "+" : "")\(set.weight) \(unit.rawValue) × \(set.reps)"
            say(String(localized: "New PR: \(exercise.name) \(what)"))
        } else {
            ticks += 1
        }
        // One typed in afterwards has no rests. In a superset the rest comes after its last exercise
        if !draft.past, !exercise.withNext || i + 1 == draft.exercises.count {
            let own = Settings.ownRest(exercise.exerciseId)
            workouts.change { $0.rest = Rest(from: now, ends: now + TimeInterval(own > 0 ? own : Settings.rest)) }
        }
        let next = draft.openAfter(i, j)
        if next != i { show(draft.exercises[next].id, scroll) }
    }

    private func takeOut(_ id: UUID) {
        workouts.change { draft in
            if let i = draft.exercises.firstIndex(where: { $0.id == id }) { draft.exercises.take(out: i) }
        }
    }

    private func finish(checked: Bool = false) {
        guard draft.sets.contains(where: \.done) else { return message = String(localized: "Tick at least one set before finishing.") }
        guard checked || draft.unticked == 0 else { return asking = true }
        if isEdit { return saveEdit() }
        if workouts.finish() { go(.home) } else { message = String(localized: "Your phone's storage is full. Free some space, then tap Finish again.") }
    }

    private func saveEdit() {
        saving = true
        message = ""
        Task {
            defer { saving = false }
            do {
                try await workouts.saveEdit()
                go(workouts.editedFrom)
            } catch {
                message = error.localizedDescription
            }
        }
    }

    private func leaveEdit() {
        workouts.stopEditing()
        go(workouts.editedFrom)
    }
}

private struct RestBar: View {
    let rest: Rest
    let now: Date
    let short: Bool // beside the keyboard's Done
    let change: (Rest?) -> Void

    var body: some View {
        let left = rest.ends.timeIntervalSince(now)
        HStack(spacing: 0) {
            Circle().stroke(Color.onInk.opacity(0.12), lineWidth: 4)
                .overlay {
                    Circle().trim(from: 0, to: min(1, left / rest.ends.timeIntervalSince(rest.from)))
                        .stroke(Color.plateRed, style: .init(lineWidth: 4, lineCap: .round)).rotationEffect(.degrees(-90)).environment(\.layoutDirection, .leftToRight)
                }
                .frame(width: 28, height: 28).accessibilityHidden(true)
            Text(verbatim: clock(left)).archivo(22, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.onInk).frame(minWidth: 64)
                .accessibilityLabel("Rest time left").accessibilityValue(clock(left))
            if !short {
                button("−15s", "15 seconds less") { change(Rest(from: rest.from, ends: rest.ends - 15)) }
                button("+15s", "15 seconds more") { change(Rest(from: rest.from, ends: rest.ends + 15)) }
            }
            Button { change(nil) } label: {
                Text("Skip").archivo(14, weight: 600).foregroundStyle(Color.ink).padding(.horizontal, 16).frame(minHeight: 44).background(Color.onInk, in: .capsule)
            }
        }
        .fixedSize(horizontal: true, vertical: false).dynamicTypeSize(...DynamicTypeSize.xxLarge) // one line, in the space there is
        .padding(.leading, 12).padding([.trailing, .vertical], 4)
        .background(Color.ink, in: .capsule)
        .shadow(color: .black.opacity(0.4), radius: 16, y: 8)
    }

    private func button(_ text: LocalizedStringKey, _ label: LocalizedStringKey, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text).archivo(14, weight: 600).foregroundStyle(Color.onInk).padding(.horizontal, 10).frame(minHeight: 44).contentShape(.rect)
        }
        .accessibilityLabel(label)
    }
}
