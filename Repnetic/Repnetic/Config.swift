import Foundation

enum Config {
    // The simulator shares the Mac's localhost, so it talks to the API running there; a phone can't
    #if targetEnvironment(simulator)
    static let api = URL(string: "http://localhost:5080/api")!
    #else
    static let api = URL(string: "https://repnetic.app/api")!
    #endif

    static let site = URL(string: "https://repnetic.app")!

    // Cloudflare Turnstile's public key, the same one the website sends to every browser
    static let siteKey = "0x4AAAAAAGjxg6Aj8Pkw0xBZ"

    // Each sign-in button shows once it's set up: README, "The Swift and Kotlin apps"
    static let appleSignIn = false
    static let googleClientId = "954227813277-5k9cp9psvr0ch1q04dha8mkch3idj3ge.apps.googleusercontent.com" // the iOS one
}
