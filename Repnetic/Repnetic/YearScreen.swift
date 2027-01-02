import SwiftUI

// "Your 2026": opens the member's year as one picture to share. Nothing until they've done enough that year; in January
// it's the year just ended. `seasonal`: only in December and January (Home)
struct YearRow: View {
    var seasonal = false
    @Environment(Stats.self) private var stats
    @AppStorage("year-row") private var shownFor = 0 // the year whose row this phone last showed: its place is held while it loads
    @State private var open = false

    var body: some View {
        let today = Calendar(identifier: .gregorian).dateComponents([.year, .month], from: .now), month = today.month!, year = month == 1 ? today.year! - 1 : today.year!
        let data = stats.years[year], enough = data.map { $0.workouts.count >= YearReview.enough }
        if !seasonal || month == 12 || month == 1 {
            Group {
                if enough ?? (shownFor == year) {
                    Button { open = true } label: {
                        HStack(spacing: 16) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Your \(String(year))").archivo(20, weight: 700, width: 75).foregroundStyle(Color.ink)
                                Text("Your year in one picture").archivo(14).foregroundStyle(Color.quiet)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            Text("Open").archivo(14, weight: 600).foregroundStyle(Color.ink).accessibilityHidden(true)
                        }
                        .padding(.horizontal, 20).padding(.vertical, 12).panel().contentShape(.rect)
                    }
                    .buttonStyle(.plain).disabled(data == nil)
                } else {
                    Color.clear.frame(height: 0).padding(.top, -16) // takes no gap of its own
                }
            }
            .task {
                try? await stats.loadYear(year)
                if let data = stats.years[year] { shownFor = data.workouts.count >= YearReview.enough ? year : 0 }
            }
            .fullScreenCover(isPresented: $open) { if let data { YearScreen(year: year, data: data) } }
        }
    }
}

private struct YearScreen: View {
    let year: Int
    let data: YearReview
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var file: URL?

    var body: some View {
        VStack(spacing: 0) {
            Button("Close") { dismiss() }.buttonStyle(PillButton()).frame(maxWidth: .infinity, alignment: .trailing).padding(.horizontal, 16)
            ScrollView { YearCard(year: year, data: data).frame(maxWidth: .infinity) }.scrollBounceBehavior(.basedOnSize)
            Group {
                if let file {
                    ShareLink("Share", item: file, preview: SharePreview("My \(String(year))", image: Image(uiImage: UIImage(contentsOfFile: file.path) ?? UIImage())))
                        .labelStyle(.titleOnly)
                } else {
                    Button("Making the picture…") {}.disabled(true)
                }
            }
            .buttonStyle(MainButton()).padding(.horizontal, 16).padding(.vertical, 12)
        }
        .background(Color.page)
        .task { file = picture(of: YearCard(year: year, data: data), named: "repnetic-\(year)", scheme) } // 1080 by 1920, a phone's screen
    }
}

// The picture itself, which is also what's on screen. No name, photo or body weight, as it's made to be posted
private struct YearCard: View {
    let year: Int
    let data: YearReview

    var body: some View {
        let unit = Settings.unit, trained = Set(data.workouts.map(Day.of)), cars = Int((data.volumeKg / YearReview.carKg).rounded())
        VStack(alignment: .leading, spacing: 0) {
            Text("My \(String(year))").archivo(40, weight: 800, width: 75).padding(.bottom, 12).accessibilityAddTraits(.isHeader)
            YearDots(year: year, trained: trained, records: Set(data.records.map(Day.of)))
            HStack(spacing: 16) {
                key("Trained", .ink)
                key("New record", .plateRed)
            }
            .padding(.top, 8).padding(.leading, 32).accessibilityHidden(true)
            Spacer(minLength: 0)
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(verbatim: whole(unit.from(kg: data.volumeKg))).archivo(48, weight: 800, width: 75).monospacedDigit()
                Text("\(unit.rawValue) lifted").archivo(16, weight: 600)
            }
            .lineLimit(1).minimumScaleFactor(0.6).accessibilityElement(children: .combine)
            if cars > 0 { Text(cars == 1 ? "As heavy as 1 car" : "As heavy as \(cars.formatted()) cars").archivo(14).foregroundStyle(Color.quiet) }
            Color.cardEdge.frame(height: 1).padding(.top, 16)
            HStack(spacing: 0) {
                figure("Workouts", String(data.workouts.count))
                figure("Hours", data.durationSec > 0 ? String(Int((Double(data.durationSec) / 3600).rounded())) : "–")
                figure("Weeks in a row", String(Week.longestStreak(trained)))
            }
            .padding(.vertical, 12)
            Color.cardEdge.frame(height: 1)
            VStack(spacing: 8) {
                ForEach(data.lifts, id: \.name) { lift in line(Text(verbatim: lift.name), "\(whole(unit.from(kg: lift.est1rmKg))) \(unit.rawValue)") }
                if let muscle = data.muscle { line(Text("Most trained").foregroundStyle(Color.quiet), named(muscle).capitalizedFirst) }
            }
            .padding(.top, 12)
            Spacer(minLength: 0)
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: "Repnetic").archivo(18, weight: 700, width: 75)
                Spacer()
                Text(verbatim: "repnetic.app").archivo(13).foregroundStyle(Color.quiet)
            }
        }
        .foregroundStyle(Color.ink).padding(EdgeInsets(top: 16, leading: 24, bottom: 20, trailing: 24)).frame(width: 360, height: 640).background(Color.page)
        .dynamicTypeSize(.large) // the same picture on every phone
    }

    private func key(_ name: LocalizedStringKey, _ colour: Color) -> some View {
        HStack(spacing: 7) {
            Circle().fill(colour).frame(width: 7, height: 7)
            Text(name).archivo(12).foregroundStyle(Color.quiet)
        }
    }

    private func figure(_ name: LocalizedStringKey, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(name).archivo(12).foregroundStyle(Color.quiet)
            Text(verbatim: value).archivo(24, weight: 800, width: 75)
        }
        .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
    }

    private func line(_ name: Text, _ value: String) -> some View {
        HStack(spacing: 16) {
            name.archivo(14).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            Text(verbatim: value).archivo(14, weight: 700)
        }
        .accessibilityElement(children: .combine)
    }
}

// A dot for every day, a row a month
private struct YearDots: View {
    let year: Int
    let trained, records: Set<String>
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let calendar = Calendar(identifier: .gregorian), today = Day.today
        Canvas { context, size in
            let scale = size.width / 312
            context.scaleBy(x: scale, y: scale)
            for month in 0..<12 {
                let first = calendar.date(from: DateComponents(year: year, month: month + 1, day: 1, hour: 12))!, y = 7 + Double(month) * 13
                context.draw(Text(first, format: .dateTime.month(.abbreviated)).font(Archivo.font(12, 400, 100, .large)).foregroundStyle(Color.quiet), at: CGPoint(x: 0, y: y), anchor: .leading)
                for n in calendar.range(of: .day, in: .month, for: first)! {
                    let day = String(format: "%04d-%02d-%02d", year, month + 1, n), did = records.contains(day) || trained.contains(day)
                    let r = !did && day > today ? 1.1 : 3.4, x = 35.4 + Double(n - 1) * 9.1
                    let colour = records.contains(day) ? Color.plateRed : trained.contains(day) ? .ink : .ink.opacity(scheme == .dark ? 0.17 : 0.055)
                    context.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)), with: .color(colour))
                }
            }
        }
        .aspectRatio(312 / 158, contentMode: .fit)
        .accessibilityElement().accessibilityLabel("\(trained.count) days trained in \(String(year)), \(records.count) of them with a new record")
    }
}
