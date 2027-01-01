import SwiftUI

struct ContentView: View {
    @State private var session = Session()
    @AppStorage("theme") private var look = "" // "dark" or "light" once they pick one: until then, the phone's

    var body: some View {
        Group {
            switch session.phase {
            case .opening:
                Brand().frame(maxWidth: .infinity, maxHeight: .infinity)
            case .noAnswer(let why):
                NoAnswer(why: why) { await session.open() }
            case .loggedOut:
                FrontDoor()
            case .loggedIn:
                MemberScreen().id(session.userId)
            }
        }
        .frame(maxWidth: .infinity)
        .background(Color.page)
        .environment(session)
        .preferredColorScheme(look.isEmpty ? nil : look == "dark" ? .dark : .light)
        .onChange(of: session.phase) { if session.phase == .loggedOut { Alerts.forgetAll() } }
        .task { await session.open() }
    }
}

private struct NoAnswer: View {
    let why: String
    let again: () async -> Void

    var body: some View {
        VStack(spacing: 24) {
            Brand()
            Text(why).archivo(16).foregroundStyle(Color.ink).multilineTextAlignment(.center)
            Button("Try again") { Task { await again() } }.buttonStyle(MainButton())
        }
        .padding(28)
        .frame(maxWidth: 432, maxHeight: .infinity)
    }
}

enum AppTab { case home, workout, calories, account }

// The tab on show. `go(.workout)` opens another
@Observable
final class Tabs {
    var now = AppTab.home
    func callAsFunction(_ tab: AppTab) { now = tab }
}

// The app once logged in: first what a member has to answer before it opens, then the tabs
private struct MemberScreen: View {
    @Environment(Session.self) private var session
    @Environment(\.scenePhase) private var scenePhase
    @State private var workouts: Workouts?
    @State private var calories: Calories?
    @State private var stats: Stats?
    @State private var error: String?
    @State private var tabs = Tabs()
    @State private var exporting = Exporting()
    @AppStorage("show-workout") private var showsWorkout = true
    @AppStorage("show-calories") private var showsCalories = true
    @State private var asked = false // the first visit's lists came, or can't
    @State private var began = false // it stays until it's over: its own saves mean there's something here

    var body: some View {
        Group {
            if let account = session.account {
                if !account.ageChecked {
                    AgeGate()
                } else if Policy.isDue(account.privacyAccepted) {
                    PrivacyGate(changed: account.privacyAccepted != nil)
                } else if let workouts, let calories, let stats {
                    Group {
                        switch firstVisit(workouts, calories) {
                        case true?: FirstDay(profile: calories.profile, done: endFirstVisit).onAppear { began = true }
                        case false?: pages(account, workouts)
                        case nil: logo // not one that then turns into the other
                        }
                    }
                    .environment(workouts).environment(calories).environment(stats)
                    .task { await askFirst(workouts, calories) }
                } else {
                    logo // never nothing: the task below only runs on something
                }
            } else if let error {
                NoAnswer(why: error, again: load)
            } else {
                logo
            }
        }
        // On opening, and on each return to the app
        .task(id: scenePhase) {
            guard scenePhase == .active else {
                if scenePhase == .background { workouts?.sync.sendNow() }
                return
            }
            if workouts == nil { (workouts, calories, stats) = (Workouts(session), Calories(session), Stats(session)) }
            workouts?.sync.fetch()
            workouts?.send()
            calories?.send()
            await load()
        }
    }

    private var logo: some View { Brand().frame(maxWidth: .infinity, maxHeight: .infinity) }

    private func load() async {
        error = nil
        do { try await session.loadAccount() } catch {
            if !(error is CancellationError) { self.error = error.localizedDescription }
        }
    }

    // MARK: The first visit

    private var firstKey: String { "first-day-\(session.userId)" }
    private func endFirstVisit() {
        UserDefaults.standard.set(true, forKey: firstKey)
        asked.toggle() // drawn again: a saved setting alone doesn't
    }

    // Nothing here yet, and no PT's invite to answer first. nil: not known yet
    private func firstVisit(_ workouts: Workouts, _ calories: Calories) -> Bool? {
        _ = asked
        if UserDefaults.standard.bool(forKey: firstKey) { return false }
        if began { return true }
        if workouts.draft != nil || workouts.stillToSend > 0 || workouts.refused != nil
            || workouts.invites?.isEmpty == false || hasSomething(workouts, calories) { return false }
        guard workouts.sync.isChecked, workouts.routines != nil, workouts.history != nil, workouts.invites != nil, calories.hasProfile else {
            return asked ? false : nil // it couldn't load: Home says so
        }
        return true
    }

    private func hasSomething(_ workouts: Workouts, _ calories: Calories) -> Bool {
        workouts.history?.isEmpty == false || workouts.routines?.isEmpty == false || calories.target != nil
    }

    // Once there's something here, the next visit needn't wait to find out
    private func askFirst(_ workouts: Workouts, _ calories: Calories) async {
        guard !UserDefaults.standard.bool(forKey: firstKey) else { return }
        async let lists: Void? = try? workouts.loadLists()
        async let invites: Void = workouts.loadInvites()
        async let profile: Void? = try? calories.loadProfile()
        _ = await (lists, invites, profile)
        if !began, hasSomething(workouts, calories) { UserDefaults.standard.set(true, forKey: firstKey) }
        asked = true
    }

    private func pages(_ account: Account, _ workouts: Workouts) -> some View {
        TabView(selection: $tabs.now) {
            Tab("Home", systemImage: "house", value: AppTab.home) { Pages { HomeScreen() } }
            // Switched off in Account. A workout still needs its page while one is open
            if showsWorkout || workouts.current != nil { Tab("Workout", systemImage: "dumbbell", value: AppTab.workout) { WorkoutScreen() } }
            if showsCalories { Tab("Calories", systemImage: "fork.knife", value: AppTab.calories) { Pages { CaloriesScreen() } } }
            Tab("Account", systemImage: "person.crop.circle", value: AppTab.account) { Pages { AccountScreen(account: account) } }
        }
        .tint(Color.ink)
        .environment(tabs)
        .modifier(KeepReminders())
        .onChange(of: Alerts.shared.tapped, initial: true) {
            switch Alerts.shared.tapped {
            case .train, .rest: tabs(showsWorkout || workouts.current != nil ? .workout : .home)
            case .weigh: return tabs(.account) // which opens the weigh-in
            case nil: break
            }
            Alerts.shared.tapped = nil
        }
        .sheet(isPresented: Binding { exporting.isOver } set: { if !$0 { exporting.forget() } }) { ExportSheet(exporting: exporting) }
        .environment(exporting)
        .sheet(isPresented: Binding { workouts.sync.ask != nil } set: { if !$0, workouts.sync.ask != nil { workouts.sync.askLater() } }) {
            if let ask = workouts.sync.ask { DraftAsk(ask: ask) { tabs(.workout) } }
        }
    }
}

// What opens over a tab's own page, from a NavigationLink to it
enum AppPage: Hashable { case progress(from: AppTab), recipes, settings(SettingsPage) }

// A tab's page and what's open over it, which closes on leaving the tab. The words "Back to …" take the place of the
// phone's own bar and its arrow
private struct Pages<Root: View>: View {
    @ViewBuilder let root: Root
    @Environment(Tabs.self) private var go
    @State private var path: [AppPage] = []

    var body: some View {
        NavigationStack(path: $path) {
            root.toolbar(.hidden, for: .navigationBar).navigationDestination(for: AppPage.self) { page in
                Group {
                    switch page {
                    case .progress(let tab): ProgressScreen(from: tab)
                    case .recipes: RecipesScreen()
                    case .settings(let page): page.screen
                    }
                }
                .toolbar(.hidden, for: .navigationBar).background { SwipeBack() }
            }
        }
        .onChange(of: go.now) { path = [] }
    }
}

// Hiding the bar also turns off the swipe from the edge that goes back: this keeps it
private struct SwipeBack: UIViewControllerRepresentable {
    private final class Rule: NSObject, UIGestureRecognizerDelegate {
        static let shared = Rule()
        func gestureRecognizerShouldBegin(_ swipe: UIGestureRecognizer) -> Bool { (swipe.view?.next as? UINavigationController)?.viewControllers.count ?? 0 > 1 }
    }
    final class Finder: UIViewController {
        override func viewWillAppear(_ animated: Bool) {
            super.viewWillAppear(animated)
            navigationController?.interactivePopGestureRecognizer?.delegate = Rule.shared
        }
    }

    func makeUIViewController(context: Context) -> Finder { Finder() }
    func updateUIViewController(_ controller: Finder, context: Context) {}
}
