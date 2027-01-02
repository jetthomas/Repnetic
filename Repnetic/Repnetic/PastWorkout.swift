import SwiftUI

// A workout done, in a list
struct PastRow: View {
    let workout: PastWorkout
    let open: () -> Void

    var body: some View { Button(action: open) { PastWords(workout: workout) }.buttonStyle(.plain) }
}

struct PastWords: View {
    let workout: PastWorkout

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: workout.name).archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text(workout.date, format: .dateTime.weekday(.abbreviated).day().month(.abbreviated)).archivo(13).foregroundStyle(Color.quiet)
            }
            .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
            Group {
                if let seconds = workout.durationSec, seconds >= 30 {
                    Text(workout.sets == 1 ? "1 set in \(Week.length(seconds))" : "\(workout.sets) sets in \(Week.length(seconds))")
                } else {
                    Text(workout.sets == 1 ? "1 set" : "\(workout.sets) sets")
                }
            }
            .archivo(15).monospacedDigit().multilineTextAlignment(.trailing).foregroundStyle(Color.quiet)
        }
        .padding(.vertical, 12).frame(minHeight: 72).contentShape(.rect)
        .overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
    }
}

// One set of a past workout. `mark`: its number, in `room` for the widest of them
struct PastSet: View {
    let mark: String
    var room: CGFloat = 18
    let set: SentWorkout.Logged
    let unit: WeightUnit

    var body: some View {
        // A bodyweight set's load is the body weight plus what was added
        let kg = set.weightKg + (set.bodyWeightKg ?? 0)
        let body = set.bodyWeightKg == nil ? nil : set.weightKg > 0
            ? String(localized: "body weight + \(plain(unit.from(kg: set.weightKg)))") : String(localized: "body weight")
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(verbatim: mark).archivo(16).foregroundStyle(Color.quiet).frame(minWidth: room, alignment: .leading)
            Text(verbatim: kg > 0 ? "\(plain(unit.from(kg: kg))) \(unit.rawValue) × \(set.reps)" : set.reps == 1 ? String(localized: "1 rep") : String(localized: "\(set.reps) reps"))
                .archivo(16).foregroundStyle(Color.ink)
            Text(verbatim: [set.type?.name, set.side.map { $0 == "L" ? String(localized: "Left") : String(localized: "Right") }, body, set.rir.map { String(localized: "RIR \($0)") }]
                .compactMap { $0 }.joined(separator: "   "))
                .archivo(13).foregroundStyle(Color.quiet)
        }
        .monospacedDigit().accessibilityElement(children: .combine)
    }
}

// A finished workout: what was done, and what can be done with it. `leave` closes it and any sheet it was opened from
struct PastSheet: View {
    let id: Int
    let from: AppTab
    var back: LocalizedStringKey = "Done"
    let leave: () -> Void
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @Environment(Tabs.self) private var go
    @State private var workout: WorkoutDetail?
    @State private var showsMenu = false
    @State private var asking = false
    @State private var busy = false
    @State private var note = ""
    @State private var message = ""
    @State private var charted: Int? // the exercise whose progress shows
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        TallSheet {
            if let workout { page(workout) } else if message.isEmpty { waiting }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if workout == nil, !message.isEmpty { Button("Try again") { Task { await load() } }.buttonStyle(PillButton()) }
        } foot: {
            HStack(spacing: 8) {
                Button(back) { dismiss() }.buttonStyle(MainButton(outline: true))
                Button(busy ? "Starting…" : "Do this again", action: again).buttonStyle(MainButton()).disabled(workout == nil || busy)
            }
        }
        .task { await load() }
        .task { try? await workouts.loadLibrary() } // the muscles, for the picture
    }

    private func load() async {
        message = ""
        do { workout = try await workouts.detail(id) } catch { if !Task.isCancelled { message = error.localizedDescription } }
    }

    private var waiting: some View {
        VStack(alignment: .leading, spacing: 16) {
            Grey(width: 140, height: 14)
            Grey(width: 180, height: 32)
            Grey(height: 48)
            Grey(height: 160, radius: 16)
        }
        .accessibilityElement().accessibilityLabel("Loading")
    }

    @ViewBuilder private func page(_ workout: WorkoutDetail) -> some View {
        let unit = Settings.unit
        HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                Text(workout.date, format: .dateTime.weekday(.wide).day().month(.wide)).archivo(14).foregroundStyle(Color.quiet)
                Text(verbatim: workout.name).archivo(30, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button { showsMenu = true } label: {
                Image(systemName: "ellipsis").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain).padding(.trailing, -10).accessibilityLabel("More")
            .sheet(isPresented: $showsMenu) {
                MenuSheet(title: workout.name, actions: [
                    MenuAction(label: String(localized: "Save as routine")) { saveAsRoutine(workout) },
                    MenuAction(label: String(localized: "Export image")) {
                        message = ""
                        let card = WorkoutPicture(workout: workout, library: workouts.library)
                        if let file = picture(of: card, named: workout.name, scheme) { share(file) } else { message = String(localized: "Couldn't make the image. Try again.") }
                    },
                    MenuAction(label: String(localized: "Edit")) {
                        workouts.edit(workout, from: from)
                        leave()
                        go(.workout)
                    },
                    MenuAction(label: String(localized: "Delete"), danger: true) { asking = true },
                ])
            }
        }
        .confirm("Delete this workout?", isPresented: $asking, message: "It's removed from your history, charts and streak for good.", yes: "Delete", action: delete)
        if !note.isEmpty { Text(verbatim: note).archivo(14).foregroundStyle(Color.ink) }
        Figures(list: workout.figures(unit))
        if let notes = workout.notes, !notes.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text("Notes").archivo(13).foregroundStyle(Color.quiet)
                Text(verbatim: notes).archivo(15).foregroundStyle(Color.ink)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 14).group()
        }
        ForEach(workout.exercises.indices, id: \.self) { i in exercise(workout.exercises[i], unit, isLast: i + 1 == workout.exercises.count) }
    }

    private func exercise(_ exercise: WorkoutDetail.Exercise, _ unit: WeightUnit, isLast: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    Text(verbatim: exercise.name).archivo(18, weight: 700, width: 75).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
                    Button("Progress") { withAnimation(.move) { charted = charted == exercise.exerciseId ? nil : exercise.exerciseId } }
                        .buttonStyle(PillButton()).padding(.trailing, -6).accessibilityLabel("Progress of \(exercise.name)").accessibilityValue(charted == exercise.exerciseId ? "Open" : "Closed")
                }
                .padding(.bottom, 2)
                if charted == exercise.exerciseId {
                    ExerciseProgress(exerciseId: exercise.exerciseId, unit: unit).padding(.bottom, 10).transition(.opacity)
                    Color.cardEdge.frame(height: 1).padding(.bottom, 8)
                }
                ForEach(exercise.sets.indices, id: \.self) { j in PastSet(mark: "\(j + 1).", set: exercise.sets[j], unit: unit) }
                if let notes = exercise.notes, !notes.isEmpty { Text(verbatim: notes).archivo(14).foregroundStyle(Color.quiet) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 14).group()
            if exercise.supersetWithNext, !isLast {
                Text("Superset with the one below").archivo(13, weight: 600).foregroundStyle(Color.ink).padding(.horizontal, 16)
            }
        }
    }

    // MARK: Doing it

    private func again() {
        guard let workout else { return }
        guard workouts.draft == nil else { return note = String(localized: "Finish or discard the workout in progress first.") }
        busy = true
        Task {
            await workouts.repeatWorkout(workout)
            leave()
            go(.workout)
        }
    }

    private func saveAsRoutine(_ workout: WorkoutDetail) {
        (note, message) = ("", "")
        guard workouts.routinesLeft > 0 else { return note = String(localized: "Keeping more than \(Routine.free) routines is part of Repnetic Plus.") }
        Task {
            do {
                try await workouts.saveRoutine(with(workout.asRoutine) { $0.clientId = newId() })
                note = String(localized: "Saved as a routine. Start it from the Workout tab.")
            } catch {
                message = error.localizedDescription
            }
        }
    }

    private func delete() {
        Task {
            do {
                try await workouts.delete(id)
                dismiss()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

// With Plus, the best in each workout that had it
private struct ExerciseProgress: View {
    let exerciseId: Int
    let unit: WeightUnit
    @Environment(Stats.self) private var stats
    @Environment(Workouts.self) private var workouts
    @State private var failed = false

    var body: some View {
        Group {
            if !workouts.plus {
                Text("Progress charts are part of Repnetic Plus.").archivo(14).foregroundStyle(Color.quiet)
            } else if let list = stats.progress[exerciseId] {
                if list.count < 3 {
                    Text("Log this exercise in 3 workouts to see your trend.").archivo(14).foregroundStyle(Color.quiet)
                } else {
                    BestBars(list: list, unit: unit)
                }
            } else if failed {
                LoadFailed(what: "Couldn't load this chart. Check your signal and try again.", retry: load)
            } else {
                Grey(height: 238, radius: 12).accessibilityLabel("Loading")
            }
        }
        .task { if workouts.plus { await load() } }
    }

    private func load() async { failed = await fails { try await stats.loadProgress(exerciseId) } }
}

extension SetType {
    var name: String {
        switch self {
        case .warmup: String(localized: "Warm-up")
        case .drop: String(localized: "Drop set")
        case .failure: String(localized: "To failure")
        }
    }
}

// Something still loading
struct Grey: View {
    var width: CGFloat?
    let height: CGFloat
    var radius: CGFloat = 6

    var body: some View {
        RoundedRectangle(cornerRadius: radius).fill(Color.muted).frame(maxWidth: width ?? .infinity).frame(height: height)
    }
}

// Every day trained, a month at a time. A tap on one shows its workouts under the month
struct CalendarSheet: View {
    let leave: () -> Void
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @State private var month = Date.now
    @State private var picked: String?
    @State private var reading: PastWorkout?
    @State private var message = ""

    private var trained: Set<String> { workouts.days ?? Set((workouts.history ?? []).map { Day.of($0.date) }) }

    var body: some View {
        let cells = Week.month(month), days = cells.compactMap { $0.map(Day.of) }, today = Day.today
        let count = days.filter(trained.contains).count
        FittedSheet {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    Button("Prev") { go(-1) }.buttonStyle(PillButton()).accessibilityLabel("Previous month")
                        .disabled(trained.min().map { $0 >= days[0] } ?? true)
                    VStack(spacing: 2) {
                        Text(month, format: .dateTime.month(.wide).year()).archivo(17, weight: 600).foregroundStyle(Color.ink)
                        Text(count == 1 ? "1 day trained" : "\(count) days trained").archivo(13).foregroundStyle(Color.quiet)
                    }
                    .frame(maxWidth: .infinity).accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
                    Button("Next") { go(1) }.buttonStyle(PillButton()).accessibilityLabel("Next month").disabled(days.contains(today))
                }
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 6) {
                    ForEach(Week.days(), id: \.self) { day in
                        Text(day, format: .dateTime.weekday(.abbreviated)).archivo(12, weight: 600).foregroundStyle(Color.quiet).padding(.bottom, 4).accessibilityHidden(true)
                    }
                    // Always six rows, so the sheet keeps one height and Prev and Next stay put
                    ForEach(0..<42, id: \.self) { i in if i < cells.count, let date = cells[i] { cell(date, today) } else { Color.clear.frame(height: 44) } }
                }
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                VStack(alignment: .leading, spacing: 14) {
                    if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                    if let picked {
                        let list = (workouts.history ?? []).filter { Day.of($0.date) == picked }
                        VStack(spacing: 0) { ForEach(list) { workout in PastRow(workout: workout) { reading = workout } } }
                        if list.isEmpty, message.isEmpty { ProgressView().frame(maxWidth: .infinity).frame(height: 72) }
                    } else {
                        Text("Tap a red day to see its workout.").archivo(13).foregroundStyle(Color.quiet)
                    }
                }
                .frame(minHeight: 72, alignment: .top)
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
        .sheet(item: $reading) { PastSheet(id: $0.id, from: .home, back: "Back to calendar", leave: leave) }
        // Further back than what has loaded: page after page, until its workouts are here
        .task(id: picked) {
            guard let picked else { return }
            do {
                while workouts.hasMore, !(workouts.history ?? []).contains(where: { Day.of($0.date) < picked }) { try await workouts.loadOlder() }
            } catch {
                if !Task.isCancelled { message = error.localizedDescription }
            }
        }
    }

    private func go(_ by: Int) {
        month = Calendar(identifier: .gregorian).date(byAdding: .month, value: by, to: month) ?? month
        (picked, message) = (nil, "")
    }

    @ViewBuilder private func cell(_ date: Date, _ today: String) -> some View {
        let day = Day.of(date), on = trained.contains(day), isToday = day == today
        let number = Text(verbatim: String(Calendar(identifier: .gregorian).component(.day, from: date)))
            .archivo(16, weight: on || isToday ? 700 : 400).foregroundStyle(on ? Color.white : isToday ? Color.onInk : Color.ink)
            .frame(width: 44, height: 44).background(on ? Color.plateRed : isToday ? Color.ink : Color.clear, in: .circle)
        if on {
            Button {
                message = ""
                picked = picked == day ? nil : day
            } label: {
                number.overlay { if picked == day { Circle().inset(by: -3).stroke(Color.ink, lineWidth: 2) } }.contentShape(.circle)
            }
            .buttonStyle(.plain).accessibilityLabel(Text(date, format: .dateTime.day().month(.wide)) + Text(", trained"))
            .accessibilityAddTraits(picked == day ? .isSelected : [])
        } else {
            number.accessibilityHidden(true)
        }
    }
}
