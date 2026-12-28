import SwiftUI

@main struct MyApp: App {
    init() { Archivo.register() }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
