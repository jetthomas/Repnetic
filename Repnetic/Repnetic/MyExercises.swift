import SwiftUI

// The member's own exercises, which only they see
struct MyExercises: View {
    private enum Open: Identifiable {
        case new, edit(LibraryExercise)
        var id: Int { if case .edit(let e) = self { e.id } else { 0 } }
        var exercise: LibraryExercise? { if case .edit(let e) = self { e } else { nil } }
    }
    static let free = 5 // as many as a free member adds; the API checks it too. More already made stay editable

    @Environment(Workouts.self) private var workouts
    @State private var open: Open?
    @State private var loading = true
    @State private var message = ""

    var body: some View {
        let mine = workouts.library.filter { $0.mine == true }, isFull = !workouts.plus && mine.count >= Self.free
        SubPage(title: "My exercises", back: "Back to Workouts") {
            Text("Add one the library is missing, with the muscles it works. Only you see it.").archivo(14).foregroundStyle(Color.quiet)
            if !mine.isEmpty {
                SettingsGroup { ForEach(mine) { e in OpenRow(verbatim: e.name, ([e.equipment].compactMap { $0 } + e.primaryMuscles).map(named).joined(separator: ", ").capitalizedFirst) { open = .edit(e) } } }
            } else if loading {
                Grey(height: 62, radius: 16).accessibilityLabel("Loading")
            } else if message.isEmpty {
                Text("You haven't added any yet.").archivo(15).foregroundStyle(Color.ink)
            }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if isFull {
                PlusNote(feature: String(localized: "Adding more than \(Self.free) exercises of your own")).frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
            } else {
                Button("Add exercise") { open = .new }.buttonStyle(MainButton(outline: true)).disabled(loading && mine.isEmpty)
            }
        }
        .task {
            do { try await workouts.loadLibrary() } catch { if !Task.isCancelled { message = error.localizedDescription } }
            loading = false
        }
        .sheet(item: $open) { ExerciseForm(exercise: $0.exercise) }
    }
}

// Adds one, or changes `exercise`
private struct ExerciseForm: View {
    private enum Picking: Identifiable { case main, also; var id: Self { self } }
    private static let equipment = ["bands", "barbell", "body only", "cable", "dumbbell", "e-z curl bar", "exercise ball", "foam roll", "kettlebells", "machine", "medicine ball", "other"]

    let exercise: LibraryExercise?
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var equipment: String
    @State private var main: [String]
    @State private var also: [String]
    @State private var picking: Picking?
    @State private var tried = false
    @State private var asking = false
    @State private var saving = false
    @State private var message = ""

    init(exercise: LibraryExercise?) {
        self.exercise = exercise
        (_name, _equipment) = (State(initialValue: exercise?.name ?? ""), State(initialValue: exercise?.equipment ?? ""))
        (_main, _also) = (State(initialValue: exercise?.primaryMuscles ?? []), State(initialValue: exercise?.secondaryMuscles ?? []))
    }

    var body: some View {
        let blank = name.allSatisfy(\.isWhitespace)
        TallSheet(fits: true) {
            SheetTitle(text: exercise == nil ? String(localized: "Add exercise") : String(localized: "Edit exercise"), about: exercise == nil ? "Only you see it." : nil)
            FormBox(
                label: String(localized: "Name"), value: name, check: Check(error: blank ? String(localized: "Enter a name for the exercise.") : nil), tried: tried) { name = $0 }
            labelled("Equipment") {
                PickButton(
                    label: String(localized: "Equipment"), options: [("", String(localized: "None"))] + Self.equipment.map { ($0, named($0).capitalizedFirst) }, picked: equipment, boxed: true) { equipment = $0 }
            }
            muscles("Main muscles", main, .main)
            muscles("Secondary muscles", also, .also)
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if exercise != nil {
                Button { asking = true } label: { Text("Delete exercise").foregroundStyle(Color.wrong) }.buttonStyle(TextButton()).disabled(saving).padding(.vertical, -8)
            }
        } foot: {
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                Button(saving ? "Saving…" : exercise == nil ? "Add exercise" : "Save changes") {
                    tried = true
                    if !blank { save() }
                }
                .buttonStyle(MainButton())
            }
            .disabled(saving)
        }
        .interactiveDismissDisabled(saving)
        .sheet(item: $picking) { which in
            let isMain = which == .main
            MuscleSheet(title: isMain ? String(localized: "Main muscles") : String(localized: "Secondary muscles"), taken: isMain ? also : main, takenBy: isMain ? "Secondary" : "Main", picked: isMain ? $main : $also)
        }
        .confirm(
            "Delete \(exercise?.name ?? "")?", isPresented: $asking, message: "It's removed from your list and from any routine it's in. One that's in a logged workout can't be deleted.", yes: "Delete") {
                guard let exercise else { return }
                run { try await workouts.deleteMine(exercise.id) }
            }
    }

    private func muscles(_ label: LocalizedStringKey, _ picked: [String], _ which: Picking) -> some View {
        let words = picked.isEmpty ? String(localized: "None") : picked.map(named).joined(separator: ", ").capitalizedFirst
        return labelled(label) {
            Button { picking = which } label: {
                HStack(spacing: 8) {
                    Text(verbatim: words).archivo(16).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down").font(.system(size: 12, weight: .semibold)).foregroundStyle(Color.quiet)
                }
                .padding(.horizontal, 12).padding(.vertical, 12).frame(minHeight: 48).contentShape(.rect)
            }
            .buttonStyle(.plain).background { Color.clear.box(wrong: false, focused: false) }.accessibilityLabel(label).accessibilityValue(words)
        }
    }

    private func save() { run { try await workouts.saveMine(NewExercise(name: name, equipment: equipment.isEmpty ? nil : equipment, primaryMuscles: main, secondaryMuscles: also), id: exercise?.id) } }

    private func run(_ work: @escaping () async throws -> Void) {
        (saving, message) = (true, "")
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

// As many muscles as it works. One in the exercise's other list is `taken`, as the API takes each once
private struct MuscleSheet: View {
    let title: String
    let taken: [String]
    let takenBy: LocalizedStringKey
    @Binding var picked: [String]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        TallSheet {
            SheetTitle(text: title)
            VStack(spacing: 8) {
                ForEach(Muscle.all, id: \.self) { muscle in
                    let on = picked.contains(muscle), isTaken = taken.contains(muscle)
                    Button { if on { picked.removeAll { $0 == muscle } } else { picked.append(muscle) } } label: {
                        HStack(spacing: 12) {
                            Text(verbatim: named(muscle).capitalizedFirst).archivo(16, weight: 500).foregroundStyle(Color.ink)
                            Spacer(minLength: 0)
                            if isTaken { Text(takenBy).archivo(14).foregroundStyle(Color.quiet) }
                            if on { Image(systemName: "checkmark").font(.system(size: 14, weight: .bold)).foregroundStyle(Color.ink) }
                        }
                        .padding(.horizontal, 16).frame(minHeight: 48).background(Color.muted, in: .rect(cornerRadius: 12))
                        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(on ? Color.ink : Color.cardEdge) }.contentShape(.rect)
                    }
                    .buttonStyle(.plain).disabled(isTaken).opacity(isTaken ? 0.5 : 1).accessibilityAddTraits(on ? .isSelected : [])
                }
            }
        } foot: {
            Button("Done") { dismiss() }.buttonStyle(MainButton())
        }
    }
}
