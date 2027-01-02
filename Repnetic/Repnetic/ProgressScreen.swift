import SwiftUI

// How training goes: the year in one picture, the lifts, the records, food next to training, and the muscles trained
struct ProgressScreen: View {
    let from: AppTab // Home or Account, to go back to
    @Environment(Stats.self) private var stats
    @Environment(Workouts.self) private var workouts
    @Environment(\.dismiss) private var dismiss
    @State private var noInsights = false // couldn't load
    @State private var noRecords = false
    @AppStorage("show-workout") private var showsWorkout = true
    @AppStorage("show-calories") private var showsCalories = true

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 0) {
                    Button(from == .account ? "Back to Account" : "Back to Home") { dismiss() }.buttonStyle(TextButton(quiet: true)).padding(.top, -12)
                    Text("Progress").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                }
                if workouts.days?.isEmpty == true, stats.records?.isEmpty != false {
                    NothingYet()
                } else {
                    if showsWorkout {
                        YearRow()
                        if workouts.plus { LiftsCard(failed: noInsights, retry: loadInsights) }
                        RecordsCard(failed: noRecords, retry: loadRecords)
                    }
                    if workouts.plus, showsWorkout, showsCalories { WorkingCard(failed: noInsights, retry: loadInsights) }
                    MusclesCard()
                    if !workouts.plus { MoreWithPlus() }
                }
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        async let insights: Void = loadInsights()
        async let records: Void = loadRecords()
        _ = await (insights, records)
    }
    private func loadInsights() async { if workouts.plus { noInsights = await fails(stats.loadInsights) } }
    private func loadRecords() async { noRecords = await fails(stats.loadRecords) }
}

func fails(_ load: () async throws -> Void) async -> Bool {
    do { try await load() } catch { return !Task.isCancelled }
    return false
}

// MARK: What each card is made of

private struct CardTop: View {
    let title: LocalizedStringKey
    var about: LocalizedStringKey?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            if let about { Text(about).archivo(14).foregroundStyle(Color.quiet) }
        }
    }
}

struct LoadFailed: View {
    let what: LocalizedStringKey
    let retry: () async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(what).archivo(14).foregroundStyle(Color.ink)
            Button("Try again") { Task { await retry() } }.buttonStyle(PillButton())
        }
    }
}

// A lift's name and its number, which can be tapped
private struct LiftRow: View {
    let name, sub, value: String
    var isNew = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 16) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: name).archivo(16).foregroundStyle(Color.ink)
                    Text(verbatim: sub).archivo(13).foregroundStyle(isNew ? Color.redText : Color.quiet)
                }
                .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                Text(verbatim: value).archivo(16, weight: 600).monospacedDigit().foregroundStyle(Color.ink).fixedSize()
            }
            .padding(.horizontal, 12).padding(.vertical, 8).frame(minHeight: 56).contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

private struct RowsWaiting: View {
    var body: some View {
        VStack(spacing: 0) {
            ForEach([112.0, 180, 150], id: \.self) { width in
                HStack {
                    VStack(alignment: .leading, spacing: 7) { Grey(width: width, height: 16); Grey(width: 76, height: 12) }
                    Grey(width: 52, height: 16)
                }
                .frame(minHeight: 56)
            }
        }
        .accessibilityElement().accessibilityLabel("Loading")
    }
}

// A name with a word under it, its bar, and its number. The bar goes under them in the largest text sizes
private struct BarRow<Bar: View>: View {
    let name, note, value: String
    var noteColour = Color.quiet
    var valueWidth: CGFloat = 34
    @ViewBuilder let bar: Bar
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric private var scale: CGFloat = 1

    var body: some View {
        Group {
            if typeSize > .xLarge {
                VStack(alignment: .leading, spacing: 8) {
                    HStack { words; Spacer(minLength: 8); number }
                    bar
                }
            } else {
                HStack(spacing: 14) {
                    words.frame(width: 112 * scale, alignment: .leading)
                    bar
                    number.frame(width: valueWidth * scale, alignment: .trailing)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: name).archivo(15).foregroundStyle(Color.ink)
            Text(verbatim: note).archivo(12, weight: 600).foregroundStyle(noteColour)
        }
    }
    private var number: some View { Text(verbatim: value).archivo(15, weight: 600).monospacedDigit().foregroundStyle(Color.ink).lineLimit(1).fixedSize() }
}

// MARK: Your lifts

private struct LiftsCard: View {
    let failed: Bool
    let retry: () async -> Void
    @Environment(Stats.self) private var stats
    @State private var picked = 0
    @State private var week: Int? // tapped on the chart

    var body: some View {
        let unit = Settings.unit
        VStack(alignment: .leading, spacing: 16) {
            if let insights = stats.insights {
                let lifts = insights.trends(unit)
                if insights.lifts == nil {
                    CardTop(title: "Your lifts", about: "How strong you are on the exercises you do most, week by week.")
                    PlusNote(feature: String(localized: "This chart"))
                } else if lifts.isEmpty {
                    CardTop(title: "Your lifts", about: "Log the same exercise with a weight in 2 different weeks to see how strong you're getting.")
                } else {
                    let shown = lifts.indices.contains(picked) ? picked : 0
                    top
                    chart(lifts[shown], insights.weeks.suffix(LiftTrend.weeks).map { Day.date($0.week).map(shortDay) ?? "" }, unit)
                    VStack(spacing: 0) {
                        ForEach(lifts.indices, id: \.self) { i in
                            LiftRow(name: lifts[i].name, sub: lifts[i].change(unit), value: "\(lifts[i].points.last!.value) \(unit.rawValue)") { (picked, week) = (i, nil) }
                                .background(i == shown ? Color.muted : Color.clear, in: .rect(cornerRadius: 12)).accessibilityAddTraits(i == shown ? .isSelected : [])
                        }
                    }
                    .padding(.horizontal, -12).padding(.bottom, -8).sensoryFeedback(.selection, trigger: picked)
                }
            } else if failed {
                CardTop(title: "Your lifts")
                LoadFailed(what: "Couldn't load your lifts. Check your signal and try again.", retry: retry)
            } else {
                top
                VStack(alignment: .leading, spacing: 8) {
                    Grey(width: 132, height: 16)
                    Grey(width: 104, height: 32)
                    Color.clear.frame(height: 106).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }.overlay(alignment: .bottom) { Color.cardEdge.frame(height: 1) }.padding(.vertical, 7).padding(.top, 8)
                    HStack { Grey(width: 40, height: 12); Spacer(); Grey(width: 40, height: 12) }
                    key
                }
                .accessibilityHidden(true)
                RowsWaiting()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    private var top: some View { CardTop(title: "Your lifts", about: "Estimated one-rep max on the exercises you do most.") }

    private var key: some View {
        HStack(spacing: 8) {
            Circle().fill(Color.plateRed).frame(width: 10, height: 10)
            Text("Your best in these 12 weeks").archivo(13).foregroundStyle(Color.quiet)
        }
        .padding(.top, 4)
    }

    private func chart(_ lift: LiftTrend, _ weeks: [String], _ unit: WeightUnit) -> some View {
        let at = lift.points.first { $0.i == week }
        return VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: lift.name).archivo(16, weight: 600).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(verbatim: "\((at ?? lift.points.last!).value) \(unit.rawValue)").archivo(36, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.ink).fixedSize()
                    Text(at != nil ? "Week of \(weeks[at!.i])" : "\(lift.change(unit)) in \(LiftTrend.weeks - lift.points[0].i) weeks").archivo(15).foregroundStyle(Color.quiet)
                }
                .accessibilityElement(children: .combine)
            }
            LiftChart(
                points: lift.points, length: LiftTrend.weeks, at: week,
                said: String(localized: "Best each week: \(lift.points.map { "\(weeks[$0.i]), \($0.value) \(unit.rawValue)" }.joined(separator: "; "))")) { week = $0 }
                .padding(.top, 8).sensoryFeedback(.selection, trigger: week)
            ChartDates(dates: [weeks.first ?? "", weeks.last ?? ""])
            key
        }
    }
}

// MARK: Personal records

private struct RecordsCard: View {
    let failed: Bool
    let retry: () async -> Void
    @Environment(Stats.self) private var stats
    @State private var all = false
    @State private var open: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let records = stats.records {
                CardTop(title: "Personal records", about: records.isEmpty ? "Your best lift on every exercise shows here once you finish a workout." : "Best estimated one-rep max, newest first.")
                if !records.isEmpty { list(records) }
            } else if failed {
                CardTop(title: "Personal records")
                LoadFailed(what: "Couldn't load your records. Check your signal and try again.", retry: retry)
            } else {
                CardTop(title: "Personal records", about: "Best estimated one-rep max, newest first.")
                RowsWaiting()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    @ViewBuilder private func list(_ records: [Record]) -> some View {
        let unit = Settings.unit
        VStack(spacing: 0) {
            ForEach(all ? records : Array(records.prefix(3))) { r in
                let isOpen = open == r.id, day = shortDay(r.at)
                VStack(alignment: .leading, spacing: 0) {
                    LiftRow(
                        name: r.name, sub: r.isNew() ? String(localized: "New, \(day)") : day,
                        value: r.reps.map { $0 == 1 ? String(localized: "1 rep") : String(localized: "\($0) reps") } ?? "\(Int(unit.from(kg: r.est1rmKg ?? 0).rounded())) \(unit.rawValue)",
                        isNew: r.isNew()) { withAnimation(.move) { open = isOpen ? nil : r.id } }
                        .accessibilityValue(isOpen ? "Open" : "Closed")
                    if isOpen { RecordMore(record: r, unit: unit).padding(.horizontal, 12).padding(.bottom, 16).transition(.opacity) }
                }
                .background(isOpen ? Color.muted : Color.clear, in: .rect(cornerRadius: 12))
            }
        }
        .padding(.horizontal, -12)
        if records.count > 3 { Button(all ? "Show fewer" : "Show all \(records.count)") { all.toggle() }.buttonStyle(MainButton(outline: true)) }
    }
}

// Its heaviest set and, with Plus, its best in each of the last 50 workouts: in reps when that's what the record is
private struct RecordMore: View {
    let record: Record
    let unit: WeightUnit
    @Environment(Stats.self) private var stats
    @Environment(Workouts.self) private var workouts
    @State private var failed = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !workouts.plus {
                heaviest
                PlusNote(feature: String(localized: "This chart"))
            } else if let list = stats.progress[record.id] {
                let bests = list.map { (at: $0.at, value: record.reps != nil ? $0.reps ?? 0 : Int(unit.from(kg: $0.est1rmKg).rounded())) }.filter { $0.value > 0 }
                if bests.count < 3 {
                    Text("Log it in 3 workouts to see its chart.").archivo(13).foregroundStyle(Color.quiet)
                } else {
                    let of = record.reps != nil ? String(localized: "reps") : unit.rawValue
                    LiftChart(
                        points: bests.enumerated().map { LinePoint(i: $0, value: $1.value) }, length: bests.count, ring: .muted, height: 96,
                        said: String(localized: "Best each workout: \(bests.map { "\(shortDay($0.at)), \($0.value) \(of)" }.joined(separator: "; "))")).padding(.top, 8)
                    ChartDates(dates: [shortDay(bests[0].at), shortDay(bests.last!.at)])
                }
                heaviest
            } else {
                if failed {
                    LoadFailed(what: "Couldn't load this chart. Check your signal and try again.", retry: load)
                } else {
                    Grey(height: 96, radius: 8).opacity(0.6).padding(.top, 8).padding(.bottom, 24).accessibilityLabel("Loading")
                }
                heaviest
            }
        }
        .task { if workouts.plus { await load() } }
    }

    private func load() async { failed = await fails { try await stats.loadProgress(record.id) } }

    @ViewBuilder private var heaviest: some View {
        if let set = record.heaviest {
            Text("Heaviest set \(record.equipment == "body only" ? "+" : "")\(plain(unit.from(kg: set.weightKg))) \(unit.rawValue) × \(set.reps) on \(shortDay(set.at))")
                .archivo(13).foregroundStyle(Color.quiet)
        }
    }
}

// MARK: What's working

private struct WorkingCard: View {
    let failed: Bool
    let retry: () async -> Void
    @Environment(Stats.self) private var stats
    @State private var all = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let insights = stats.insights {
                let good = insights.good
                if good < Insights.weeks {
                    sixWeeks(insights, good)
                } else if insights.lifts == nil {
                    CardTop(title: "What's working", about: "You've logged enough weeks to see how your food lines up with your lifts.")
                    PlusNote(feature: String(localized: "What's working"))
                } else {
                    CardTop(title: "What's working", about: "Your food next to your training, from the \(good) weeks you logged both.")
                    found(insights.patterns(Settings.unit))
                }
            } else if failed {
                CardTop(title: "What's working")
                LoadFailed(what: "Couldn't load what's working. Check your signal and try again.", retry: retry)
            } else {
                CardTop(title: "What's working")
                RowsWaiting()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    @ViewBuilder private func sixWeeks(_ insights: Insights, _ good: Int) -> some View {
        CardTop(title: "What's working", about: "Log food on 4 or more days and do a workout, for \(Insights.weeks) weeks, to see how your food lines up with your lifts.")
        Text("\(good) of \(Insights.weeks) weeks so far").archivo(16, weight: 600).foregroundStyle(Color.ink)
        HStack(spacing: 0) {
            ForEach(0..<Insights.weeks, id: \.self) { i in
                ZStack {
                    Circle().fill(i < good ? Color.plateRed : i == good ? Color.ink : Color.clear)
                    if i > good { Circle().strokeBorder(Color.cardEdge) }
                    if i < good {
                        Image(systemName: "checkmark").font(.system(size: 13, weight: .bold)).foregroundStyle(.white)
                    } else {
                        Text(verbatim: String(i + 1)).archivo(14, weight: 600).foregroundStyle(i == good ? Color.onInk : Color.quiet).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                    }
                }
                .frame(width: 36, height: 36).frame(maxWidth: .infinity)
            }
        }
        .accessibilityHidden(true)
        Text(verbatim: insights.thisWeek).archivo(14).foregroundStyle(Color.quiet)
    }

    @ViewBuilder private func found(_ patterns: [Insights.Pattern]) -> some View {
        if patterns.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                Text("Nothing stands out yet").archivo(16, weight: 600).foregroundStyle(Color.ink)
                Text("Better lifts and more sets haven't lined up with your food so far. We look again every week.").archivo(14).foregroundStyle(Color.quiet)
            }
        } else {
            ForEach(all ? patterns : Array(patterns.prefix(1)), id: \.title) { pattern in
                if pattern.title != patterns[0].title { Color.cardEdge.frame(height: 1) }
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: pattern.title).archivo(16, weight: 600).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text(verbatim: pattern.measure).archivo(13).foregroundStyle(Color.quiet)
                    VStack(spacing: 14) {
                        ForEach(pattern.rows, id: \.label) { row in
                            BarRow(name: row.label, note: String(localized: "\(row.weeks) weeks"), value: row.text, valueWidth: 58) {
                                Meter(part: row.value / pattern.rows[0].value, colour: row.label == pattern.rows[0].label ? .plateRed : .quiet)
                            }
                        }
                    }
                    .padding(.top, 12)
                }
            }
            Text("These are patterns, not proof. Sleep, stress and your plan change your lifts too.").archivo(14).foregroundStyle(Color.quiet)
            if patterns.count > 1 { Button(all ? "Show less" : "Show all \(patterns.count)") { all.toggle() }.buttonStyle(MainButton(outline: true)) }
        }
    }
}

// MARK: Muscles trained

private struct MusclesCard: View {
    @Environment(Stats.self) private var stats
    @Environment(Workouts.self) private var workouts
    @State private var picked: Int?
    @State private var shown: Int? // the days last loaded: they stay until the ones picked arrive
    @State private var muscle: String?
    @State private var failed = false

    var body: some View {
        let plus = workouts.plus, days = picked ?? (plus ? 7 : 30), averaged = plus && days > 7
        let from = stats.muscles[days] != nil ? days : shown ?? days, rows = stats.muscles[from]
        let weekly = Muscle.aWeek(rows ?? [], days: from), aWeek = Dictionary(uniqueKeysWithValues: weekly.map { ($0.muscle, $0.sets) })
        let counts = Dictionary((rows ?? []).map { ($0.muscle, $0.sets) }, uniquingKeysWith: max)
        VStack(alignment: .leading, spacing: 16) {
            CardTop(title: "Muscles trained", about: about(days, averaged, plus))
            PickButton(label: String(localized: "Days to show"), options: (plus ? [7, 30, 90, 365] : [7, 30]).map { ($0, String(localized: "Last \($0) days")) }, picked: days, boxed: true) { picked = $0 }
            if rows == nil, failed {
                LoadFailed(what: "Couldn't load your progress. Check your signal and try again.") { await load(days) }
            } else {
                VStack(spacing: 12) {
                    BodyMap(shades: aWeek.mapValues { Week.shade($0) }, height: 300, labels: true, cut: .hero, picked: muscle) { muscle = $0 == muscle ? nil : $0 }.accessibilityHidden(true)
                    said((plus ? aWeek : counts)[muscle ?? ""] ?? 0, averaged).multilineTextAlignment(.center).frame(maxWidth: .infinity).accessibilityHidden(true)
                }
                .sensoryFeedback(.selection, trigger: muscle)
                if rows == nil {
                    RowsWaiting()
                } else if plus {
                    VStack(spacing: 16) { ForEach(weekly, id: \.muscle) { row($0) } }
                } else {
                    counted(counts, from)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        .task(id: days) { await load(days) }
    }

    private func load(_ days: Int) async {
        failed = await fails { try await stats.loadMuscles(days) }
        if stats.muscles[days] != nil { shown = days }
    }

    private func about(_ days: Int, _ averaged: Bool, _ plus: Bool) -> LocalizedStringKey {
        let sets = averaged ? String(localized: "Sets a week, on average over the last \(days) days.") : String(localized: "Sets in the last \(days) days.")
        return plus ? "\(sets) Between the dashed lines, 10 to 20 a week, is where most lifters grow best." : "\(sets) The redder the muscle, the more sets."
    }

    private func said(_ sets: Double, _ averaged: Bool) -> some View {
        Group {
            if let muscle {
                Text("\(Text(verbatim: named(muscle).capitalizedFirst).foregroundStyle(Color.ink)) \(sets == 0 ? String(localized: "not trained") : averaged ? sets == 1 ? String(localized: "1 set a week") : String(localized: "\(plain(sets)) sets a week") : sets == 1 ? String(localized: "1 set") : String(localized: "\(plain(sets)) sets"))")
            } else {
                Text("Tap a muscle to see its name")
            }
        }
        .archivo(14).foregroundStyle(Color.quiet)
    }

    // The bar runs to a quarter past the target, so between the dashed lines is 10 to 20
    private func row(_ r: MuscleSets) -> some View {
        BarRow(
            name: named(r.muscle).capitalizedFirst, note: Muscle.note(r.sets), value: plain(r.sets),
            noteColour: r.sets < Muscle.target.lowerBound ? .quiet : r.sets > Muscle.target.upperBound ? .redText : .right) {
                Meter(part: r.sets / 25, colour: .plateRed).overlay {
                    GeometryReader { space in
                        Path { path in
                            for part in [0.4, 0.8] {
                                path.move(to: CGPoint(x: space.size.width * part, y: -4))
                                path.addLine(to: CGPoint(x: space.size.width * part, y: space.size.height + 4))
                            }
                        }
                        .stroke(Color.quiet, style: .init(lineWidth: 1, dash: [3, 2]))
                    }
                }
            }
    }

    @ViewBuilder private func counted(_ counts: [String: Double], _ days: Int) -> some View {
        let trained = Muscle.all.filter { counts[$0] ?? 0 > 0 }.sorted { counts[$0]! > counts[$1]! }, not = Muscle.all.filter { counts[$0] ?? 0 == 0 }
        if trained.isEmpty {
            Text("Nothing logged in the last \(days) days.").archivo(14).foregroundStyle(Color.quiet)
        } else {
            VStack(spacing: 0) {
                ForEach(trained, id: \.self) { m in
                    Color.cardEdge.frame(height: 1)
                    HStack {
                        Text(verbatim: named(m).capitalizedFirst).archivo(15)
                        Spacer()
                        Text(verbatim: plain(counts[m]!)).archivo(15, weight: 600).monospacedDigit()
                    }
                    .foregroundStyle(Color.ink).frame(minHeight: 40).accessibilityElement(children: .combine)
                }
            }
            if !not.isEmpty { Text("Not trained: \(not.map(named).joined(separator: ", ")).").archivo(14).foregroundStyle(Color.quiet) }
        }
    }
}

extension String {
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}

// MARK: Without Plus, and without a workout

private struct MoreWithPlus: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            CardTop(title: "See more with Plus")
            VStack(alignment: .leading, spacing: 12) {
                line("A strength chart for each of your lifts")
                line("What's working: your food next to your lifts")
                line("Sets a week for each muscle, against a target")
                line("Up to a year of muscle history")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    private func line(_ text: LocalizedStringKey) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: "checkmark").font(.system(size: 13, weight: .bold)).foregroundStyle(Color.right).accessibilityHidden(true)
            Text(text).archivo(15).foregroundStyle(Color.ink)
        }
    }
}

private struct NothingYet: View {
    @Environment(Tabs.self) private var go

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            BodyMap(shades: [:], height: 270, labels: true, cut: .hero).accessibilityHidden(true)
            CardTop(title: "Your progress starts with your first workout", about: "Finish one and this page shows the muscles you trained and your best lift on every exercise.")
            Button { go(.workout) } label: { Label("Start workout", systemImage: "play.fill") }.buttonStyle(MainButton(red: true))
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
    }
}
