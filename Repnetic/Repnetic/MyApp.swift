import SwiftUI
import UserNotifications

@main struct MyApp: App {
    init() {
        Archivo.register()
        UNUserNotificationCenter.current().delegate = Alerts.shared
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
