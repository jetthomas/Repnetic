import SwiftUI
import UniformTypeIdentifiers

// MARK: Everything out

// The export of everything they've logged. It belongs to the app, not Account's page, so it goes on when they leave it
@Observable
final class Exporting {
    private enum State { case idle, working(Int?), ready(URL), failed(String) }

    private var state = State.idle
    @ObservationIgnored private var session: Session?

    var isWorking: Bool { if case .working = state { true } else { false } }
    var percent: Int? { if case .working(let percent) = state { percent } else { nil } } // nil: there's only one page
    var file: URL? { if case .ready(let file) = state { file } else { nil } }
    var problem: String { if case .failed(let why) = state { why } else { "" } }
    var isOver: Bool { file != nil || !problem.isEmpty }

    func start(_ session: Session) {
        guard !isWorking else { return }
        self.session = session
        state = .working(nil)
        Task {
            do {
                let log = try await session.wholeLog { done, pages in if pages > 1 { state = .working(min(99, 100 * done / pages)) } }
                let file = URL.temporaryDirectory.appending(path: "repnetic-export-\(Day.today).csv")
                // The byte-order mark tells Excel it's UTF-8, so names like "Crème brûlée" stay readable
                try Data("\u{FEFF}\(log.csv)".utf8).write(to: file)
                state = .ready(file)
            } catch {
                state = .failed(error.localizedDescription)
            }
        }
    }

    func again() { if let session { forget(); start(session) } }

    func forget() {
        if let file { try? FileManager.default.removeItem(at: file) }
        state = .idle
    }
}

// Over whatever page they're on once it's done
struct ExportSheet: View {
    let exporting: Exporting
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                if exporting.problem.isEmpty {
                    SheetTitle(text: String(localized: "Your export is ready"), about: "As a spreadsheet, with all your workouts, food, weigh-ins, water and measurements.")
                    Button("Save or send it") { if let file = exporting.file { share(file) } }.buttonStyle(MainButton())
                } else {
                    SheetTitle(text: String(localized: "Your export stopped"), about: "\(exporting.problem)")
                    Button("Try again") { exporting.again() }.buttonStyle(MainButton())
                }
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
    }
}

// MARK: Workouts in

// Workouts from another app's CSV file, or everything from Repnetic's own. They check which library exercise each name in
// it is, or skip it, then each workout is saved like a new one
struct ImportScreen: View {
    private struct Name: Identifiable { var id: String }
    private struct Progress { var done = 0, sending = 0, total = 1, seconds = 1.5 } // `seconds`: how long the last batch took

    @Environment(Session.self) private var session
    @Environment(Workouts.self) private var workouts
    @State private var choosing = false
    @State private var showsHelp = false
    @State private var file: CsvFile?
    @State private var choices: [String: LibraryExercise] = [:] // without the skipped ones
    @State private var unit = Settings.unit
    @State private var picking: Name?
    @State private var progress: Progress?
    @State private var shown = 0.0 // the bar's percentage, which moves on while a batch is out
    @State private var notice = ""
    @State private var problem = ""

    var body: some View {
        SubPage(title: "Import workouts", back: "Back to Workouts") {
            if let file { chosen(file) } else { start }
        }
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.commaSeparatedText, .plainText]) { result in
            if case .success(let url) = result { Task { await read(url) } }
        }
        .sheet(item: $picking) { name in
            ExercisePicker(title: String(localized: "Save “\(name.id)” as"), add: "Save as this") { exercise in
                choices[name.id] = exercise
                picking = nil
            }
        }
        // A batch takes a moment, so the bar moves on at a steady pace meanwhile, and stops just short of its end
        .task(id: progress?.done) {
            guard let progress else { return }
            let saved = 100 * Double(progress.done) / Double(progress.total), aim = 100 * (Double(progress.done) + 0.95 * Double(progress.sending)) / Double(progress.total)
            shown = max(shown, saved)
            while !Task.isCancelled, shown < aim {
                try? await Task.sleep(for: .milliseconds(100))
                shown = max(shown, min(aim, shown + (aim - saved) / 10 / progress.seconds))
            }
        }
    }

    // MARK: Before a file

    @ViewBuilder private var start: some View {
        VStack(alignment: .leading, spacing: 16) {
            if !notice.isEmpty { Text(verbatim: notice).archivo(15, weight: 500).foregroundStyle(Color.ink) }
            Text("Choose a CSV file: another app's export of your workouts, or everything from Repnetic's own.").archivo(15).foregroundStyle(Color.ink)
            if !problem.isEmpty { Text(verbatim: problem).archivo(14).foregroundStyle(Color.wrong) }
            Button("Choose file") { choosing = true }.buttonStyle(MainButton())
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        VStack(alignment: .leading, spacing: 0) {
            Button { showsHelp.toggle() } label: {
                HStack {
                    Text("What the file should look like").archivo(16, weight: 500).foregroundStyle(Color.ink).multilineTextAlignment(.leading)
                    Spacer()
                    Text(showsHelp ? "Hide" : "Show").archivo(14).foregroundStyle(Color.quiet)
                }
                .frame(minHeight: 56).contentShape(.rect)
            }
            .buttonStyle(.plain)
            if showsHelp {
                VStack(alignment: .leading, spacing: 14) {
                    Text("A CSV file with a header row, then one row per set. Sets with the same date and workout name make one workout, like this:")
                    ScrollView(.horizontal) { Text(verbatim: CsvFile.example).font(.system(.caption, design: .monospaced)).foregroundStyle(Color.ink).lineSpacing(5).fixedSize().padding(12) }.group()
                    Text("Date, Exercise Name and Reps are needed. Weight (blank for bodyweight), Workout Name, Duration, Set Order (W, D or F for warm-up, drop or failure), RPE and Workout Notes are optional.")
                    Text("Weights can be kg or lb: you choose after picking the file. Rows without reps are skipped, and other columns are ignored.")
                    Text("Files with start_time, exercise_title and reps columns work too, along with title, end_time, description, superset_id, set_type, weight_kg or weight_lbs, and rpe.")
                    Text("A file saved with Export in Account brings back your food, weigh-ins, water and measurements too. Anything already in your account is left as it is.")
                }
                .archivo(14).foregroundStyle(Color.quiet).padding(.top, 4).padding(.bottom, 18)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).panel()
    }

    // MARK: One chosen

    @ViewBuilder private func chosen(_ file: CsvFile) -> some View {
        // Ones with no match first: they're the ones to look at
        let names = file.names.sorted { a, b in (choices[a.name] != nil ? 1 : 0, b.sets, a.name) < (choices[b.name] != nil ? 1 : 0, a.sets, b.name) }, unmatched = names.count { choices[$0.name] == nil }
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: about(file)).archivo(16, weight: 600).foregroundStyle(Color.ink)
                if !problem.isEmpty {
                    Text(verbatim: problem).archivo(14).foregroundStyle(Color.wrong)
                } else if file.skipped > 0 {
                    Text(file.skipped == 1 ? "1 timed or distance set has no reps, so it's left out." : "\(file.skipped) timed or distance sets have no reps, so they're left out.").archivo(14).foregroundStyle(Color.quiet)
                }
            }
            if file.unit == nil { labelled("Weights in this file are in") { Segmented(options: WeightUnit.allCases.map { ($0, $0.rawValue) }, picked: unit) { unit = $0 } }.disabled(progress != nil) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        if !names.isEmpty {
            SettingsGroup(title: unmatched == 0 ? "Exercises" : "Exercises, \(unmatched) to pick or skip") {
                ForEach(names, id: \.name) { name, sets in row(name, sets) }
            }
            .disabled(progress != nil)
        }
        if progress != nil {
            Text("Saving \(Int(shown))%…").archivo(16, weight: 600).monospacedDigit().foregroundStyle(Color.ink).frame(maxWidth: .infinity, minHeight: 52)
                .background(alignment: .leading) { GeometryReader { size in Color.plateRed.frame(width: size.size.width * shown / 100) } }
                .background(Color.muted).clipShape(.capsule).accessibilityAddTraits(.updatesFrequently)
        } else {
            HStack(spacing: 8) {
                Button("Cancel") { (self.file, problem) = (nil, "") }.buttonStyle(MainButton(outline: true))
                Button("Import") { Task { await save(file) } }.buttonStyle(MainButton())
            }
        }
    }

    private func row(_ name: String, _ sets: Int) -> some View {
        let exercise = choices[name], count = sets == 1 ? String(localized: "1 set") : String(localized: "\(sets) sets")
        return HStack(spacing: 4) {
            RowWords(name: Text(verbatim: name), about: exercise.map { Text("Saved as \($0.name), \(count)") } ?? Text("Skipped, \(count)"))
            Button(exercise == nil ? "Pick" : "Change") { picking = Name(id: name) }.buttonStyle(SmallButton()).padding(.horizontal, 10).accessibilityLabel("Pick the exercise for \(name)")
            if exercise != nil {
                Button { choices[name] = nil } label: { Text("Skip").foregroundStyle(Color.quiet) }.buttonStyle(SmallButton()).padding(.horizontal, 10).accessibilityLabel("Skip \(name)")
            }
        }
        .padding(.leading, 20).padding(.trailing, 8).padding(.vertical, 8).frame(minHeight: 62)
    }

    // "85 foods, 1 weigh-in": without the ones there are none of
    private func counted(workouts: Int = 0, _ log: (food: Int, weights: Int, water: Int, tapes: Int)) -> String {
        func count(_ n: Int, _ one: String, _ more: String) -> String? { n == 0 ? nil : n == 1 ? one : more }
        return [
            count(workouts, String(localized: "1 workout"), String(localized: "\(workouts) workouts")), count(log.food, String(localized: "1 food"), String(localized: "\(log.food) foods")),
            count(log.weights, String(localized: "1 weigh-in"), String(localized: "\(log.weights) weigh-ins")), count(log.water, String(localized: "1 day of water"), String(localized: "\(log.water) days of water")),
            count(log.tapes, String(localized: "1 measurement"), String(localized: "\(log.tapes) measurements")),
        ].compactMap { $0 }.joined(separator: ", ")
    }

    private func sizes(_ log: CsvFile.Log?) -> (Int, Int, Int, Int) { (log?.food.count ?? 0, log?.bodyWeights.count ?? 0, log?.water.count ?? 0, log?.measurements.count ?? 0) }

    private func about(_ file: CsvFile) -> String {
        let more = counted(sizes(file.log))
        guard let first = file.workouts.first, let last = file.workouts.last else { return "\(more)." }
        let all = String(localized: "\(counted(workouts: file.workouts.count, (0, 0, 0, 0))), \(shortDay(first.start)) to \(shortDay(last.start)).")
        return more.isEmpty ? all : all + String(localized: " Also \(more).")
    }

    // MARK: Doing it

    private func read(_ url: URL) async {
        (problem, notice) = ("", "")
        do {
            let isOurs = url.startAccessingSecurityScopedResource()
            defer { if isOurs { url.stopAccessingSecurityScopedResource() } }
            let found = try CsvFile(String(decoding: Data(contentsOf: url), as: UTF8.self))
            guard !found.workouts.isEmpty || sizes(found.log) != (0, 0, 0, 0) else { throw ApiError(message: String(localized: "This file has nothing to import.")) }
            try await workouts.loadLibrary()
            (choices, unit) = (matchExercises(found.names.map(\.name), workouts.library), found.unit ?? Settings.unit)
            file = found
        } catch {
            problem = error.localizedDescription
        }
    }

    private func save(_ file: CsvFile) async {
        (problem, shown, progress) = ("", 0, Progress())
        UIApplication.shared.isIdleTimerDisabled = true // a locked phone stops it
        defer { (UIApplication.shared.isIdleTimerDisabled, progress) = (false, nil) }
        var done = 0, total = 0
        do {
            // Repnetic's own export may be of this very account, so only what's missing from it is saved
            let there = file.log == nil ? nil : try await session.wholeLog(), fresh = there.map(file.newWorkouts) ?? file.workouts
            let log = there.flatMap { there in file.log.map { NewLog($0, beside: there) } }, ids = choices.mapValues(\.id)
            let todo = fresh.compactMap { $0.toSend(unit, ids) }.filter { $0.date <= .now } // the API refuses one in the future
            // A request each, and how many it saves. Workouts go 25 at a time, which is the API's limit
            var jobs: [(saves: Int, send: () async throws -> Void)] = stride(from: 0, to: todo.count, by: 25).map { i in
                let batch = Array(todo[i..<min(i + 25, todo.count)])
                return (batch.count, { try await session.send("POST", "/workouts/import", ["workouts": batch]) })
            }
            if let log {
                jobs += log.food.map { foods in
                    (foods.foods.count, { try await session.send("POST", "/me/food/many", WaitingFoods.Body(date: foods.date, meal: foods.meal, foods: foods.foods)) })
                }
                jobs += log.bodyWeights.map { day in (1, { try await session.send("PUT", "/me/weights", day) }) }
                jobs += log.water.map { day in (1, { try await session.send("PUT", "/me/water", day) }) }
                jobs += log.measurements.map { day in (1, { try await session.send("PUT", "/me/measurements", day) }) }
            }
            total = jobs.reduce(0) { $0 + $1.saves }
            var seconds = 1.5
            for job in jobs {
                progress = Progress(done: done, sending: job.saves, total: total, seconds: seconds)
                let started = Date()
                try await job.send()
                done += job.saves
                seconds = max(0.2, Date().timeIntervalSince(started))
            }
            shown = 100
            try? await Task.sleep(for: .milliseconds(300)) // so the bar is seen to finish
            if let log {
                let added = counted(workouts: todo.count, (log.food.reduce(0) { $0 + $1.foods.count }, log.bodyWeights.count, log.water.count, log.measurements.count))
                let same = log.there + file.workouts.count - fresh.count
                notice = [
                    added.isEmpty ? String(localized: "Nothing new to add.") : String(localized: "Added \(added)."), same == 0 ? nil : String(localized: "\(same) already in your account."),
                    log.old == 0 ? nil : String(localized: "\(log.old) over 10 years old, left out."),
                ].compactMap { $0 }.joined(separator: " ")
            } else {
                notice = todo.count == 1 ? String(localized: "Done: 1 workout from the file is in your history.") : String(localized: "Done: \(todo.count) workouts from the file are in your history.")
            }
            self.file = nil
            AccessibilityNotification.Announcement(notice).post()
        } catch {
            problem = total == 0 ? error.localizedDescription
                : String(localized: "Stopped after \(done) of \(total): \(error.localizedDescription) Importing the file again skips the ones already saved.")
        }
        if done > 0 { try? await workouts.loadLists() }
    }
}
