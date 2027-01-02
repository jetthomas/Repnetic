import SwiftUI

// Export image: a day's calories, or a workout, as a picture to share. Laid out like the website's (.share-card in
// index.css), 1080 wide and at least 1350 tall, taller if there's a lot in it

// The picture's file. nil if the phone couldn't make it
@MainActor func picture(of card: some View, named name: String, _ scheme: ColorScheme) -> URL? {
    let picture = ImageRenderer(content: card.environment(\.colorScheme, scheme))
    picture.scale = 3
    let safe = name.lowercased().replacing(/[^\p{L}\p{N}]+/, with: "-").trimmingCharacters(in: ["-"])
    let file = URL.temporaryDirectory.appending(path: "\(safe.isEmpty ? "workout" : safe).png")
    guard let png = picture.uiImage?.pngData(), (try? png.write(to: file)) != nil else { return nil }
    return file
}

// Opens the phone's own share sheet over whatever is showing. Not in a SwiftUI sheet, where it came up empty (iOS 27)
@MainActor func share(_ file: URL) {
    var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
    while let over = top?.presentedViewController, !over.isBeingDismissed { top = over }
    guard let top else { return }
    let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    // On an iPad it's a bubble, which needs a place to point at
    sheet.popoverPresentationController?.sourceView = top.view
    sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
    top.present(sheet, animated: true)
}

struct CaloriesPicture: View {
    let date: Date
    let foods: [DayFood]
    let target: Targets?

    var body: some View {
        let all = foods.map(\.food), eaten = all.total(\.kcal), left = target.map { Double($0.kcal) - eaten }
        let goal = target.map { [(String(localized: "Goal"), kcal(Double($0.kcal)))] } ?? []
        let rest = left.map { [($0 < 0 ? String(localized: "Over") : String(localized: "left-to-eat", defaultValue: "Left"), kcal(abs($0)))] } ?? []
        ShareCard(date: date, title: String(localized: "Calories"), stats: [(String(localized: "Eaten"), kcal(eaten))] + goal + rest) {
            MacroMeters(foods: all, target: target)
            ForEach(Meal.allCases.filter { meal in foods.contains { $0.meal == meal } }, id: \.self) { meal in
                let here = foods.filter { $0.meal == meal }.map(\.food)
                VStack(spacing: 0) {
                    line(meal.name, here.total(\.kcal), weight: 600).padding(.bottom, 6)
                    ForEach(here.indices, id: \.self) { i in
                        Color.cardEdge.frame(height: 1)
                        line(here[i].name, here[i].kcal, weight: 400).padding(.vertical, 6)
                    }
                }
            }
        }
    }

    private func kcal(_ n: Double) -> String { String(localized: "\(whole(n)) kcal") }

    private func line(_ name: String, _ amount: Double, weight: Int) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(verbatim: name).archivo(13, weight: weight).frame(maxWidth: .infinity, alignment: .leading)
            Text(verbatim: kcal(amount)).archivo(13).monospacedDigit().foregroundStyle(Color.quiet)
        }
    }
}

struct WorkoutPicture: View {
    let workout: WorkoutDetail
    let library: [LibraryExercise] // empty: no signal, so no body

    var body: some View {
        let unit = Settings.unit, shades = workout.shades(library)
        ShareCard(date: workout.date, title: workout.name, stats: workout.figures(unit)) {
            if !shades.isEmpty { BodyMap(shades: shades, height: 200, cut: .page) }
            ForEach(workout.exercises.indices, id: \.self) { i in
                let sets = workout.exercises[i].sets.filter { $0.type != .warmup } // left out, as they are in the volume
                if !sets.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(verbatim: workout.exercises[i].name).archivo(13, weight: 600)
                        Wrap(spacing: 6) {
                            ForEach(sets.indices, id: \.self) { j in
                                let kind = [sets[j].type?.name, sets[j].side].compactMap { $0 }
                                HStack(spacing: 6) {
                                    ForEach(kind, id: \.self) { Text(verbatim: $0).foregroundStyle(Color.quiet) }
                                    Text(verbatim: sets[j].short(unit))
                                }
                                .archivo(12).monospacedDigit().lineLimit(1).padding(.horizontal, 10).padding(.vertical, 4)
                                .background(Color.card, in: .capsule).overlay { Capsule().strokeBorder(Color.cardEdge) }
                            }
                        }
                    }
                }
            }
        }
    }
}

extension WorkoutDetail {
    func figures(_ unit: WeightUnit) -> [(name: String, value: String)] {
        [
            (String(localized: "Duration"), durationSec.map { Week.length($0) } ?? "–"),
            (String(localized: "Sets"), String(sets)),
            (String(localized: "Volume"), "\(whole(unit.from(kg: volumeKg))) \(unit.rawValue)"),
        ]
    }

    // The muscles worked: full where an exercise aims at them, dimmer where it only helps
    func shades(_ library: [LibraryExercise]) -> [String: Double] {
        var shades: [String: Double] = [:]
        for exercise in exercises where exercise.sets.contains(where: { $0.type != .warmup }) {
            guard let known = library.first(where: { $0.id == exercise.exerciseId }) else { continue }
            for muscle in known.secondaryMuscles where shades[muscle] == nil { shades[muscle] = 0.4 }
            for muscle in known.primaryMuscles { shades[muscle] = 1 }
        }
        return shades
    }
}

extension SentWorkout.Logged {
    // "80 kg × 8", or "BW + 10 kg × 8" on a bodyweight set: what lifters write
    func short(_ unit: WeightUnit) -> String {
        let weight = "\(plain(unit.from(kg: weightKg))) \(unit.rawValue)"
        return "\(bodyWeightKg == nil ? weight : weightKg > 0 ? String(localized: "BW + \(weight)") : String(localized: "BW")) × \(reps)"
    }
}

private struct ShareCard<Content: View>: View {
    let date: Date
    let title: String
    let stats: [(name: String, value: String)]
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            // With the one over the foot, a short card's words sit in the middle of it
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 4) {
                Text(date, format: .dateTime.weekday(.wide).day().month(.wide).year()).archivo(12).foregroundStyle(Color.quiet)
                Text(verbatim: title).archivo(30, weight: 800, width: 75)
            }
            VStack(spacing: 14) {
                Color.cardEdge.frame(height: 1)
                HStack(spacing: 12) {
                    ForEach(stats, id: \.name) { name, value in
                        if name != stats.first?.name { Color.cardEdge.frame(width: 1, height: 40) }
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: name).archivo(12).foregroundStyle(Color.quiet)
                            Text(verbatim: value).archivo(20, weight: 700, width: 75).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                Color.cardEdge.frame(height: 1)
            }
            content
            Spacer(minLength: 0)
            HStack {
                Image(.logo).resizable().frame(width: 24, height: 24)
                Text(verbatim: "Repnetic").archivo(14, weight: 800)
                Spacer()
                Text(verbatim: "repnetic.app").archivo(12).foregroundStyle(Color.quiet)
            }
        }
        .foregroundStyle(Color.ink).padding(24).frame(width: 360).frame(minHeight: 450).background(Color.page)
        .dynamicTypeSize(.large) // the same picture on every phone
    }
}

// One after another, going on to a new line when there's no room left
private struct Wrap: Layout {
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity, places = places(subviews, width)
        return CGSize(width: width, height: zip(places, subviews).map { $0.y + $1.sizeThatFits(.unspecified).height }.max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (place, view) in zip(places(subviews, bounds.width), subviews) { view.place(at: CGPoint(x: bounds.minX + place.x, y: bounds.minY + place.y), proposal: .unspecified) }
    }

    private func places(_ subviews: Subviews, _ width: CGFloat) -> [CGPoint] {
        var (x, y) = (CGFloat(0), CGFloat(0))
        return subviews.map { view in
            let size = view.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width { (x, y) = (0, y + size.height + spacing) }
            defer { x += size.width + spacing }
            return CGPoint(x: x, y: y)
        }
    }
}
