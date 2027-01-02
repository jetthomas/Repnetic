import Observation
import SwiftUI
import UserNotifications

// What the phone says by itself: reminders to train and to weigh in, and a rest that's over. All set on this phone, and
// none until the member turns one on in Account, which is when iPhone asks them to allow notifications
@Observable
final class Alerts: NSObject, UNUserNotificationCenterDelegate {
    enum Kind: String { case train, weigh, rest }
    struct Alert: Equatable { var kind: Kind, at: Date }

    static let shared = Alerts()
    private(set) var isBlocked = false // in the phone's Settings
    var tapped: Kind? // opened the app, and not gone to yet
    @ObservationIgnored var showsRest = false // the workout is on screen, and says so itself

    private static var center: UNUserNotificationCenter { .current() }

    func check() async { isBlocked = await Self.center.notificationSettings().authorizationStatus == .denied }

    // Asks the first time. False: they said no, now or before
    func allow() async -> Bool {
        let yes = (try? await Self.center.requestAuthorization(options: [.alert, .sound])) ?? false
        await check()
        return yes
    }

    // MARK: A rest

    static func rest(_ ends: Date?) {
        center.removePendingNotificationRequests(withIdentifiers: [Kind.rest.rawValue])
        guard UserDefaults.standard.bool(forKey: "rest-alert"), let ends, ends > .now else { return }
        send(Kind.rest.rawValue, .rest, String(localized: "Rest over"), String(localized: "Time for your next set."), at: UNTimeIntervalNotificationTrigger(timeInterval: max(1, ends.timeIntervalSinceNow), repeats: false))
    }

    // MARK: Reminders

    struct Reminders: Equatable {
        var days: String? // to train on: "135" is Monday, Wednesday and Friday. nil: not reminded
        var trainAt: Int // minutes after midnight
        var weighs: Bool
        var weighAt: Int
    }

    // iPhone keeps at most 64, and can't skip one day of a repeating one, so each is set by itself
    // shortcut: four weeks of them, set again each time the app opens. Someone away for longer stops getting them
    static let ahead = 28

    // None for today once it's done
    static func plan(_ r: Reminders, trained: Bool, weighed: Bool, now: Date = .now) -> [Alert] {
        let calendar = Calendar(identifier: .gregorian), today = Day.of(now)
        return (0..<ahead).flatMap { n -> [Alert] in
            guard let day = Day.date(Day.add(n, to: today)) else { return [] }
            let weekday = (calendar.component(.weekday, from: day) + 5) % 7 + 1 // 1 is Monday
            func at(_ minutes: Int) -> Date? { calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: day) }
            let train = r.days?.contains(String(weekday)) == true && !(n == 0 && trained) ? at(r.trainAt) : nil
            let weigh = r.weighs && !(n == 0 && weighed) ? at(r.weighAt) : nil
            return [train.map { Alert(kind: .train, at: $0) }, weigh.map { Alert(kind: .weigh, at: $0) }].compactMap { $0 }.filter { $0.at > now }
        }
    }

    // `next`: the routine to do next, named in the first one only, as it changes once that's done
    static func set(_ r: Reminders, trained: Bool, weighed: Bool, next: String?) {
        forgetReminders()
        let all = plan(r, trained: trained, weighed: weighed), first = all.first { $0.kind == .train }
        for alert in all {
            let when = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day, .hour, .minute], from: alert.at)
            let title = alert.kind == .train ? String(localized: "Time to train") : String(localized: "Time to weigh in")
            let body = alert.kind == .weigh ? String(localized: "Tap to log your weight.")
                : alert == first ? next.map { String(localized: "\($0) is next.") } ?? String(localized: "Tap to start a workout.") : String(localized: "Tap to start a workout.")
            send("\(alert.kind.rawValue)-\(Day.of(alert.at))", alert.kind, title, body, at: UNCalendarNotificationTrigger(dateMatching: when, repeats: false))
        }
    }

    // Every id they could have, so there's no waiting to hear which are set
    static func forgetReminders() {
        let days = (0...ahead).map { Day.add($0, to: Day.today) }
        center.removePendingNotificationRequests(withIdentifiers: days.flatMap { ["\(Kind.train.rawValue)-\($0)", "\(Kind.weigh.rawValue)-\($0)"] })
    }

    // Logged out: nothing more for whoever it was
    static func forgetAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    private static func send(_ id: String, _ kind: Kind, _ title: String, _ body: String, at when: UNNotificationTrigger) {
        let content = UNMutableNotificationContent()
        (content.title, content.body, content.sound, content.categoryIdentifier) = (title, body, .default, kind.rawValue)
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: when))
    }

    // MARK: With the app open, and a tap

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        let isRest = notification.request.content.categoryIdentifier == "rest"
        return await MainActor.run { isRest && showsRest } ? [] : [.banner, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let kind = response.notification.request.content.categoryIdentifier
        await MainActor.run { tapped = Kind(rawValue: kind) }
    }
}

// Keeps the reminders in step with the settings and with what's been done today
struct KeepReminders: ViewModifier {
    @Environment(Workouts.self) private var workouts
    @Environment(Stats.self) private var stats
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("remind-train") private var trains = false
    @AppStorage("remind-days") private var days = "135"
    @AppStorage("remind-train-at") private var trainAt = Settings.trainAt
    @AppStorage("remind-weigh") private var weighs = false
    @AppStorage("remind-weigh-at") private var weighAt = Settings.weighAt

    private struct Now: Equatable { var reminders: Alerts.Reminders, trained, weighed: Bool, next: String?, today: String }
    private var now: Now {
        Now(
            reminders: .init(days: trains ? days : nil, trainAt: trainAt, weighs: weighs, weighAt: weighAt), trained: workouts.trainedToday, weighed: stats.weights?.last?.date == Day.today,
            next: nextRoutine(workouts.routines ?? [], workouts.history ?? [])?.routine.name, today: Day.today)
    }

    func body(content: Content) -> some View {
        content
            .task(id: now) { Alerts.set(now.reminders, trained: now.trained, weighed: now.weighed, next: now.next) }
            .task(id: scenePhase) {
                guard scenePhase == .active else { return }
                await Alerts.shared.check()
                if weighs { try? await stats.loadWeights() } // one on another device counts
            }
    }
}
