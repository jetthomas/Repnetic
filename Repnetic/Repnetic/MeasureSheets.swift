import SwiftUI

// A box for today's number with its button beside it
private struct LogBox: View {
    let label: String
    @Binding var typed: String
    let logged: String? // today's already, which a new one replaces
    let check: Check
    let tried: Bool
    let ready: Bool
    let log: () -> Void
    @FocusState private var typing: Bool

    var body: some View {
        HStack(alignment: .fieldBox, spacing: 8) {
            FormBox(label: label, value: typed, kind: .decimal, prompt: logged ?? "", check: check, tried: tried) { typed = $0 }.focused($typing)
            Button(logged == nil ? "Log" : "Update") {
                typing = false // a box being typed in keeps its own text
                log()
            }
            .buttonStyle(PillButton()).disabled(!ready || typed.isEmpty || check.error != nil)
        }
    }
}

private struct Removable: View {
    let name, sub: String
    var value = ""
    let label: String
    let remove: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: name).archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text(verbatim: sub).archivo(13).foregroundStyle(Color.quiet)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !value.isEmpty { Text(verbatim: value).archivo(16, weight: 600).monospacedDigit().foregroundStyle(Color.ink) }
            Button(action: remove) { Text("Remove").foregroundStyle(Color.wrong) }.buttonStyle(TextButton()).accessibilityLabel(label)
        }
        .padding(.vertical, 6).frame(minHeight: 60).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
    }
}

// Today's weigh-in, the goal, and the trend of the last 90
struct WeightSheet: View {
    @Environment(Stats.self) private var stats
    @Environment(\.dismiss) private var dismiss
    @State private var typed = ""
    @State private var tried = false
    @State private var all = false
    @State private var asking = false
    @State private var removing: WeighIn?
    @State private var saving = false
    @State private var message = ""
    @State private var logged = 0 // each one buzzes

    private let unit = Settings.unit
    private func text(_ kg: Double) -> String { "\(plain(unit.from(kg: kg))) \(unit.rawValue)" }
    private func day(_ w: WeighIn) -> String { Day.date(w.date).map(weekday) ?? w.date }

    var body: some View {
        let weights = stats.weights ?? [], today = weights.last { $0.date == Day.today }
        TallSheet(fits: true) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Weight").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                if let last = weights.last {
                    let every = Settings.weighInEvery, often = Settings.often(every).lowercased(), next = Day.add(every, to: last.date)
                    Text(next <= Day.today ? "Weigh-in due today, \(often)" : "Next weigh-in \(weekday(Day.date(next) ?? .now)), \(often)").archivo(14).foregroundStyle(Color.quiet)
                }
            }
            LogBox(
                label: String(localized: "Today's weight (\(unit.rawValue))"), typed: $typed, logged: today.map { plain(unit.from(kg: $0.kg)) },
                check: check, tried: tried, ready: stats.weights != nil && !saving) { log(closing: false) }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if let goal = stats.goalKg { GoalBox(kg: goal, latest: weights.last?.kg, unit: unit) }
            if weights.count > 1 {
                WeightTrend(weights: weights, goalKg: stats.goalKg ?? nil, unit: unit)
            } else if stats.weights != nil {
                Text("Log your weight on two different days to see your trend.").archivo(14).foregroundStyle(Color.quiet)
            } else if message.isEmpty {
                Grey(height: 140, radius: 12).accessibilityLabel("Loading")
            }
            if !weights.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Weigh-ins").archivo(16, weight: 600).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    VStack(spacing: 0) {
                        ForEach(weights.reversed().prefix(all ? .max : 3)) { w in
                            Removable(name: text(w.kg), sub: day(w), label: String(localized: "Remove \(text(w.kg)) on \(day(w))")) { (removing, asking) = (w, true) }
                        }
                    }
                    if weights.count > 3 { Button(all ? "Show fewer" : "Show all weigh-ins") { all.toggle() }.buttonStyle(MainButton(outline: true)) }
                }
                .padding(.top, 4)
            }
        } foot: {
            Button(saving ? "Saving…" : "Done") { log(closing: true) }.buttonStyle(MainButton()).disabled(saving || !typed.isEmpty && stats.weights == nil)
        }
        .sensoryFeedback(.success, trigger: logged)
        .task { await load() }
        .confirm(
            "Remove \(removing.map { text($0.kg) } ?? "")?", isPresented: $asking,
            message: "Your weigh-in on \(removing.map(day) ?? "") goes, and your trend is worked out again.", yes: "Remove") {
                guard let removing else { return }
                run { try await stats.remove(removing) }
            }
    }

    private var check: Check { bodyWeightCheck(typed, unit) }

    private func load() async {
        async let goal: Void? = try? stats.loadGoal() // the sheet works without it
        do {
            try await stats.loadWeights()
            message = ""
        } catch {
            if !Task.isCancelled { message = error.localizedDescription }
        }
        _ = await goal
    }

    // Done logs what's typed too, rather than lose it
    private func log(closing: Bool) {
        guard !typed.isEmpty else { return dismiss() }
        tried = true
        guard check.error == nil, stats.weights != nil, let number = Double(typed) else { return }
        let was = typed
        (typed, tried) = ("", false)
        run {
            do { try await stats.weighIn(unit.toKg(number)) } catch {
                if typed.isEmpty { typed = was }
                throw error
            }
            logged += 1
            if closing { dismiss() }
        }
    }

    private func run(_ save: @escaping () async throws -> Void) {
        (saving, message) = (true, "")
        Task {
            defer { saving = false }
            do {
                try await save()
                try? await stats.loadWeights()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

// The weight they're aiming for: a button until there is one, then how far off it the latest weigh-in is
private struct GoalBox: View {
    let kg: Double?
    let latest: Double?
    let unit: WeightUnit
    @Environment(Stats.self) private var stats
    @State private var typed: String? // nil: not being changed
    @State private var saving = false
    @State private var message = ""

    var body: some View {
        if let typed {
            let check = typed.isEmpty ? Check(error: String(localized: "Enter a weight.")) : bodyWeightCheck(typed, unit)
            VStack(alignment: .leading, spacing: 12) {
                FormBox(label: String(localized: "Goal weight (\(unit.rawValue))"), value: typed, kind: .decimal, check: check) { self.typed = $0 }
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                HStack(spacing: 8) {
                    Button("Cancel") { self.typed = nil }.buttonStyle(MainButton(outline: true))
                    Button(saving ? "Saving…" : "Save") { save(Double(typed).map(unit.toKg)) }.buttonStyle(MainButton()).disabled(saving || check.error != nil)
                }
                if kg != nil {
                    Button { save(nil) } label: { Text("Remove goal").foregroundStyle(Color.wrong) }.buttonStyle(TextButton()).disabled(saving).padding(.vertical, -6)
                }
            }
            .padding(16).group()
        } else if let kg {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Goal weight \(plain(unit.from(kg: kg))) \(unit.rawValue)").archivo(16, weight: 600).foregroundStyle(Color.ink)
                    if let latest {
                        let left = tenth(unit.from(kg: latest) - unit.from(kg: kg))
                        Text(left == 0 ? "You’re there" : left > 0 ? "\(plain(left)) \(unit.rawValue) to lose" : "\(plain(-left)) \(unit.rawValue) to gain").archivo(13).foregroundStyle(Color.quiet)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button("Change") { open() }.buttonStyle(TextButton()).padding(.horizontal, 10).accessibilityLabel("Change goal weight")
            }
            .padding(EdgeInsets(top: 10, leading: 16, bottom: 10, trailing: 8)).group()
        } else {
            Button("Set a goal weight") { open() }.buttonStyle(TextButton()).padding(.vertical, -8)
        }
    }

    private func open() { (typed, message) = (kg.map { plain(unit.from(kg: $0)) } ?? "", "") }

    private func save(_ kg: Double?) {
        (saving, message) = (true, "")
        Task {
            defer { saving = false }
            do {
                try await stats.saveGoal(kg)
                typed = nil
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

// A body part's measurement for today, and each part's latest with its change since the first
struct MeasurementsSheet: View {
    @Environment(Stats.self) private var stats
    @Environment(\.dismiss) private var dismiss
    @State private var part = Tape.Part.waist
    @State private var typed = ""
    @State private var tried = false
    @State private var saving = false
    @State private var message = ""
    @State private var logged = 0

    private let unit = Tape.Unit(Settings.unit)
    private var check: Check { unit.check(typed) }

    var body: some View {
        let tapes = stats.tapes ?? [], today = tapes.last { $0.date == Day.today && $0.part == part }
        TallSheet(fits: true) {
            Text("Body measurements").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            labelled("Body part") {
                PickButton(label: String(localized: "Body part"), options: Tape.Part.allCases.map { ($0, $0.name) }, picked: part, boxed: true) { (part, typed, tried) = ($0, "", false) }
            }
            LogBox(
                label: String(localized: "\(part.name) today (\(unit.rawValue))"), typed: $typed, logged: today.map { plain(unit.from(cm: $0.cm)) },
                check: check, tried: tried, ready: stats.tapes != nil && !saving) { log(closing: false) }
                .id(part) // a new box, as one being typed in keeps its own text
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if !tapes.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Tape.byPart(tapes), id: \.part) { part, first, last in
                        let on = shortDay(Day.date(last.date) ?? .now), value = "\(plain(unit.from(cm: last.cm))) \(unit.rawValue)"
                        Removable(
                            name: part.name, sub: first == last ? on : String(localized: "\(last.change(from: first, unit)) since \(shortDay(Day.date(first.date) ?? .now))"), value: value,
                            label: String(localized: "Remove \(part.name), \(value) on \(on)")) { run { try await stats.remove(last) } }
                    }
                }
                .disabled(saving)
            } else if stats.tapes != nil {
                Text("Log a measurement to see how it changes over time.").archivo(14).foregroundStyle(Color.quiet)
            } else if message.isEmpty {
                Grey(height: 60, radius: 12).accessibilityLabel("Loading")
            }
        } foot: {
            Button(saving ? "Saving…" : "Done") { log(closing: true) }.buttonStyle(MainButton()).disabled(saving || !typed.isEmpty && stats.tapes == nil)
        }
        .sensoryFeedback(.success, trigger: logged)
        .task { do { try await stats.loadTapes() } catch { if !Task.isCancelled { message = error.localizedDescription } } }
    }

    private func log(closing: Bool) {
        guard !typed.isEmpty else { return dismiss() }
        tried = true
        guard check.error == nil, stats.tapes != nil, let number = Double(typed) else { return }
        let was = (part, typed)
        (typed, tried) = ("", false)
        run {
            do { try await stats.measure(was.0, unit.toCm(number)) } catch {
                if typed.isEmpty, part == was.0 { typed = was.1 }
                throw error
            }
            logged += 1
            if closing { dismiss() }
        }
    }

    private func run(_ save: @escaping () async throws -> Void) {
        (saving, message) = (true, "")
        Task {
            defer { saving = false }
            do {
                try await save()
                try? await stats.loadTapes()
            } catch {
                message = error.localizedDescription
            }
        }
    }
}
