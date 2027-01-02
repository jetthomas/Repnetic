import SwiftUI

// A lift's line, its best marked in red. A point's `i` is its place from 0 to `length` - 1. `onPick` gets the one tapped,
// or nil when it was picked already. `ring`: the colour behind the chart, so a dot stands clear of the line
struct LiftChart: View {
    let points: [LinePoint]
    let length: Int
    var at: Int?
    var ring = Color.card
    var height: CGFloat = 120
    let said: String // the picture in words, for VoiceOver
    var onPick: ((Int?) -> Void)?

    var body: some View {
        GeometryReader { space in
            let best = points.map(\.value).max() ?? 0
            let low = min(best - 10, points.map(\.value).min() ?? 0) // at least 10 apart, so 1 kg up and down looks small
            let x = { (i: Int) in (2 + Double(i) * 96 / Double(length - 1)) / 100 * space.size.width }
            let spot = { (p: LinePoint) in CGPoint(x: x(p.i), y: (6 + Double(best - p.value) * 88 / Double(best - low)) / 100 * space.size.height) }
            ZStack {
                Path { path in
                    for y in [0.06, 0.94] {
                        path.move(to: CGPoint(x: 0, y: y * space.size.height))
                        path.addLine(to: CGPoint(x: space.size.width, y: y * space.size.height))
                    }
                }
                .stroke(Color.cardEdge)
                Path { $0.addLines(points.map(spot)) }.stroke(Color.ink, style: .init(lineWidth: 2, lineCap: .round, lineJoin: .round))
                if let top = points.first(where: { $0.value == best }) { dot(.plateRed).position(spot(top)) }
                if let picked = points.first(where: { $0.i == at }) { dot(.ink).position(spot(picked)) }
            }
            .contentShape(.rect)
            .onTapGesture { place in
                guard let i = points.min(by: { abs(x($0.i) - place.x) < abs(x($1.i) - place.x) })?.i else { return }
                onPick?(i == at ? nil : i)
            }
        }
        .frame(height: height).allowsHitTesting(onPick != nil)
        .accessibilityElement(children: .ignore).accessibilityLabel(said)
    }

    private func dot(_ colour: Color) -> some View { Circle().fill(colour).frame(width: 10, height: 10).padding(2).background(ring, in: .circle) }
}

// What's at the ends of a chart, and in its middle
struct ChartDates: View {
    let dates: [String]

    var body: some View {
        HStack {
            ForEach(dates.indices, id: \.self) { i in
                if i > 0 { Spacer(minLength: 0) }
                Text(verbatim: dates[i])
            }
        }
        .archivo(12).foregroundStyle(Color.quiet).accessibilityHidden(true)
    }
}

// An exercise's best estimated one-rep max in each workout that had it, oldest first
struct BestBars: View {
    let list: [Best]
    let unit: WeightUnit

    var body: some View {
        let values = list.map { Int(unit.from(kg: $0.est1rmKg).rounded()) }, best = values.max() ?? 0, top = max(10, (Double(best) / 10).rounded(.up) * 10)
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Estimated one-rep max (\(unit.rawValue))").archivo(14, weight: 600).foregroundStyle(Color.ink)
                Text("Your best set in each of the last \(list.count) workouts").archivo(13).foregroundStyle(Color.quiet)
            }
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(verbatim: String(best)).archivo(36, weight: 700, width: 75).foregroundStyle(Color.ink)
                Text("\(unit.rawValue) best").archivo(14).foregroundStyle(Color.quiet)
            }
            HStack(alignment: .bottom, spacing: list.count > 16 ? 2 : 6) {
                ForEach(values.indices, id: \.self) { i in
                    VStack(spacing: 4) {
                        // Over a dozen, the numbers would run into each other: only the best one's
                        if list.count <= 12 || i == values.firstIndex(of: best) {
                            Text(verbatim: String(values[i])).archivo(11).monospacedDigit().foregroundStyle(Color.quiet).fixedSize().frame(width: 1).dynamicTypeSize(...DynamicTypeSize.large)
                        }
                        UnevenRoundedRectangle(topLeadingRadius: 4, topTrailingRadius: 4).fill(Color.ink).frame(height: 96 * Double(values[i]) / top)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: 120, alignment: .bottom).overlay(alignment: .bottom) { Color.fieldEdge.frame(height: 1) }
            ChartDates(dates: [0, (list.count - 1) / 2, list.count - 1].map { shortDay(list[$0].at) })
        }
        .accessibilityElement().accessibilityLabel("Estimated one-rep max (\(unit.rawValue))")
        .accessibilityValue(zip(list, values).map { "\(shortDay($0.at)), \($1)" }.joined(separator: "; "))
    }
}

// The weigh-ins over time, spaced by date, read out above it: the latest, or the one under a finger drawn across it.
// `goal` is a dashed line, and the plot reaches it however far off it is
struct WeightTrend: View {
    let weights: [WeighIn]
    let goalKg: Double?
    let unit: WeightUnit
    @State private var at: Int?

    var body: some View {
        let values = weights.map { unit.from(kg: $0.kg) }, goal = goalKg.map { unit.from(kg: $0) }, all = values + [goal].compactMap { $0 }
        // At least 1 kg (or lb) top to bottom, so a day's water weight doesn't look like a cliff
        let pad = max(0, 1 - (all.max()! - all.min()!)) / 2, low = (all.min()! - pad).rounded(.down), high = (all.max()! + pad).rounded(.up)
        let days = weights.map { Day.date($0.date) ?? .now }, span = days.last!.timeIntervalSince(days[0])
        let xs = days.map { $0.timeIntervalSince(days[0]) / span }, now = at.flatMap { weights.indices.contains($0) ? $0 : nil } ?? weights.count - 1
        let y = { (value: Double) in (high - value) / (high - low) }
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                let by = tenth(unit.from(kg: weights.last!.kg - weights[0].kg)), since = shortDay(days[0])
                Text(by == 0 ? "No change since \(since)" : "\(moved(by, unit.rawValue)) since \(since)").archivo(14).foregroundStyle(Color.quiet)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(verbatim: "\(plain(values[now])) \(unit.rawValue)").archivo(28, weight: 700, width: 75).monospacedDigit().foregroundStyle(Color.ink)
                    Text("on \(weekday(days[now]))").archivo(14).foregroundStyle(Color.quiet)
                }
            }
            .accessibilityElement(children: .combine)
            GeometryReader { space in
                let w = space.size.width, h = space.size.height
                ZStack(alignment: .topLeading) {
                    if let goal {
                        Path { path in
                            path.move(to: CGPoint(x: 0, y: y(goal) * h))
                            path.addLine(to: CGPoint(x: w, y: y(goal) * h))
                        }
                        .stroke(Color.quiet, style: .init(lineWidth: 1, dash: [3, 3]))
                        // At the left, clear of the latest weight, and under the line when there's no room over it
                        Text("Goal").archivo(12).foregroundStyle(Color.quiet).fixedSize()
                            .alignmentGuide(.top) { y(goal) * h < $0.height + 2 ? -2 - y(goal) * h : $0.height + 2 - y(goal) * h }
                    }
                    if at != nil { Color.quiet.frame(width: 1, height: h).position(x: xs[now] * w, y: h / 2) }
                    Path { $0.addLines(values.indices.map { CGPoint(x: xs[$0] * w, y: y(values[$0]) * h) }) }
                        .stroke(Color.ink, style: .init(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    Circle().fill(Color.ink).frame(width: 10, height: 10).padding(2).background(Color.card, in: .circle).position(x: xs[now] * w, y: y(values[now]) * h)
                }
                .contentShape(.rect)
                .gesture(SidewaysDrag { x in at = x.flatMap { x in xs.indices.min { abs(xs[$0] * w - x) < abs(xs[$1] * w - x) } } })
            }
            .frame(height: 140)
            .overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }.overlay(alignment: .bottom) { Color.cardEdge.frame(height: 1) }
            .overlay(alignment: .topLeading) { mark(high).alignmentGuide(.top) { $0.height / 2 } }
            .overlay(alignment: .bottomLeading) { mark(low).alignmentGuide(.bottom) { $0.height / 2 } }
            .padding(.leading, 30).padding(.trailing, 6).padding(.vertical, 6)
            .accessibilityElement(children: .ignore).accessibilityLabel("Weight (\(unit.rawValue))")
            .accessibilityValue(values.indices.map { "\(weekday(days[$0])), \(plain(values[$0]))" }.joined(separator: "; "))
            ChartDates(dates: [weekday(days[0]), weekday(days.last!)]).padding(.leading, 30)
        }
        .sensoryFeedback(.selection, trigger: at) { _, new in new != nil }
    }

    // In the space at the left of the plot
    private func mark(_ value: Double) -> some View {
        Text(verbatim: plain(value)).archivo(12).foregroundStyle(Color.quiet).lineLimit(1).minimumScaleFactor(0.5).frame(width: 24, alignment: .trailing)
            .alignmentGuide(.leading) { _ in 30 }.dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }
}

// A finger drawn sideways: up and down still scrolls the page under it. nil: it's lifted
private struct SidewaysDrag: UIGestureRecognizerRepresentable {
    let moved: (CGFloat?) -> Void

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            guard let speed = (gesture as? UIPanGestureRecognizer)?.velocity(in: gesture.view) else { return false }
            return abs(speed.x) > abs(speed.y)
        }
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator() }
    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.delegate = context.coordinator
        return pan
    }
    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
        moved(pan.state == .began || pan.state == .changed ? context.converter.localLocation.x : nil)
    }
}

// "24 Dec" and "Thu 24 Dec", with the year only when it's far enough away to be unclear, as on the website
func shortDay(_ date: Date) -> String { dayText(date, .dateTime.day().month(.abbreviated)) }
func weekday(_ date: Date) -> String { dayText(date, .dateTime.weekday(.abbreviated).day().month(.abbreviated)) }
private func dayText(_ date: Date, _ style: Date.FormatStyle) -> String {
    date.formatted(abs(date.timeIntervalSinceNow) < 300 * 24 * 60 * 60 ? style : style.year())
}
