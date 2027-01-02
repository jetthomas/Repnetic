import SwiftUI

// The exercise library, to pick one from. Searched on the phone, so it works with no signal. With Plus, how to do one
// can be read first, and `add` is the button under its steps
struct ExercisePicker: View {
    let title: String
    let add: LocalizedStringKey
    var swapping: Int? // the exercise being swapped: its muscle is shown first, without it
    var sharedOnly = false // for a client, who can't see this member's own exercises
    let onPick: (LibraryExercise) -> Void
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var search = ""
    @State private var muscle = ""
    @State private var recentIds: [Int] = []
    @State private var reading: LibraryExercise?
    @State private var message = ""

    private var matches: [LibraryExercise] {
        let words = search.trimmingCharacters(in: .whitespaces).lowercased()
        func rank(_ e: LibraryExercise) -> Int { // the exact name, then names starting with it, then the rest
            let name = e.name.lowercased()
            return name == words ? 0 : name.hasPrefix(words) ? 1 : 2
        }
        var found = workouts.library.filter {
            $0.id != swapping && !(sharedOnly && $0.mine == true) && (words.isEmpty || $0.name.lowercased().contains(words)) && (muscle.isEmpty || ($0.primaryMuscles + $0.secondaryMuscles).contains(muscle))
        }
        // For a swap, the ones mainly for the muscle come first: an ab roller works the shoulders too
        if swapping != nil { found = found.filter { $0.primaryMuscles.contains(muscle) } + found.filter { !$0.primaryMuscles.contains(muscle) } }
        return words.isEmpty ? found : (0...2).flatMap { r in found.filter { rank($0) == r } }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(verbatim: title).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Spacer()
                Button("Close") { dismiss() }.buttonStyle(PillButton())
            }
            .padding(.bottom, 12)
            // Side by side, or under each other in the largest text sizes
            (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))) {
                TextField("", text: $search, prompt: Text("Search exercises").foregroundStyle(Color.quiet))
                    .autocorrectionDisabled().submitLabel(.search).archivo(16).foregroundStyle(Color.ink)
                    .padding(.horizontal, 12).frame(minHeight: 44).box(wrong: false, focused: false).accessibilityLabel("Search exercises")
                PickButton(
                    label: String(localized: "Muscle"),
                    options: [("", String(localized: "All muscles"))] + Set(workouts.library.flatMap(\.primaryMuscles)).sorted().map { ($0, named($0).capitalizedFirst) },
                    picked: muscle) { muscle = $0 }
            }
            .padding(.bottom, 12)
            if !message.isEmpty { Text(message).archivo(14).foregroundStyle(Color.wrong).padding(.bottom, 12) }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    let recent = search.isEmpty && muscle.isEmpty ? recentIds.compactMap { id in workouts.library.first { $0.id == id && id != swapping && !(sharedOnly && $0.mine == true) } } : []
                    if !recent.isEmpty {
                        group("Recent")
                        ForEach(recent) { row($0) }
                        group("All exercises")
                    }
                    if workouts.library.isEmpty {
                        if message.isEmpty { ProgressView().frame(maxWidth: .infinity).padding(24) }
                    } else if matches.isEmpty {
                        Text("No matches").archivo(15).foregroundStyle(Color.quiet).padding(.vertical, 16)
                    }
                    ForEach(matches) { row($0) }
                }
            }
            .scrollDismissesKeyboard(.immediately)
        }
        .padding([.horizontal, .top], 20).background(Color.card)
        .presentationDragIndicator(.visible)
        .task {
            showMuscle()
            do { try await workouts.loadLibrary() } catch { message = error.localizedDescription }
            showMuscle()
        }
        .task { recentIds = await workouts.recentExercises() }
        .sheet(item: $reading) { exercise in
            TallSheet {
                SheetTitle(text: exercise.name)
                HowToSteps(exercise: exercise)
            } foot: {
                HStack(spacing: 8) {
                    Button("Back to the list") { reading = nil }.buttonStyle(MainButton(outline: true))
                    Button(add) { onPick(exercise) }.buttonStyle(MainButton())
                }
            }
        }
    }

    private func showMuscle() {
        if muscle.isEmpty, let swapping, let first = workouts.library.first(where: { $0.id == swapping })?.primaryMuscles.first { muscle = first }
    }

    private func group(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(13, weight: 600).foregroundStyle(Color.quiet).padding(.top, 16).accessibilityAddTraits(.isHeader)
    }

    private func row(_ exercise: LibraryExercise) -> some View {
        HStack(spacing: 8) {
            Button { onPick(exercise) } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: exercise.name).archivo(16).foregroundStyle(Color.ink)
                    Text(verbatim: (exercise.primaryMuscles + [exercise.equipment].compactMap { $0 }).map(named).joined(separator: ", "))
                        .archivo(13).foregroundStyle(Color.quiet)
                }
                .padding(.vertical, 8).multilineTextAlignment(.leading).frame(maxWidth: .infinity, minHeight: 60, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.plain)
            if workouts.plus, exercise.howTo == true {
                Button { reading = exercise } label: {
                    Text("How to").archivo(14, weight: 500).foregroundStyle(Color.quiet).padding(.leading, 8).frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel("How to do \(exercise.name)")
            }
        }
        .overlay(alignment: .bottom) { Color.cardEdge.frame(height: 1) }
    }
}
