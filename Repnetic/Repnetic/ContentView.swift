import SwiftUI

struct ContentView: View {
    @State private var session = Session()

    var body: some View {
        Group {
            switch session.phase {
            case .opening:
                Brand().frame(maxWidth: .infinity, maxHeight: .infinity)
            case .noAnswer(let why):
                VStack(spacing: 24) {
                    Brand()
                    Text(why).archivo(16).foregroundStyle(Color.ink).multilineTextAlignment(.center)
                    Button("Try again") { Task { await session.open() } }.buttonStyle(MainButton())
                }
                .padding(28)
                .frame(maxWidth: 432, maxHeight: .infinity)
            case .loggedOut:
                LoginScreen()
            case .loggedIn:
                HomeScreen()
            }
        }
        .frame(maxWidth: .infinity)
        .background(Color.page)
        .environment(session)
        .task { await session.open() }
    }
}

// shortcut: holds the place of the real Home screen, replace it when that's built
private struct HomeScreen: View {
    @Environment(Session.self) private var session
    @State private var message = ""
    @State private var loading = false

    var body: some View {
        VStack(spacing: 16) {
            Brand()
            Text(session.firstName.isEmpty ? "You're logged in" : "Hi \(session.firstName), you're logged in")
                .archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink)
                .multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
            Text("Workouts and calories are coming to this app. Until then, they're on repnetic.app.")
                .archivo(15).foregroundStyle(Color.quiet).multilineTextAlignment(.center)
            if !message.isEmpty { Text(message).archivo(14).foregroundStyle(Color.wrong).multilineTextAlignment(.center) }
            Button(loading ? "Logging out…" : "Log out") {
                loading = true
                message = ""
                Task {
                    defer { loading = false }
                    do { try await session.logOut() } catch { message = error.localizedDescription }
                }
            }
            .buttonStyle(MainButton()).disabled(loading).padding(.top, 8)
        }
        .padding(28)
        .frame(maxWidth: 432, maxHeight: .infinity)
        .task { await session.loadName() }
    }
}
