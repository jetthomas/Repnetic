import Foundation
import Observation
import Security

// Who's logged in. The access token is only ever in memory; the 30-day one is in the Keychain
@Observable
final class Session {
    enum Phase: Equatable { case opening, noAnswer(String), loggedOut, loggedIn }

    private(set) var phase = Phase.opening
    private(set) var firstName = ""
    private var token = ""
    private let api = Api()

    // Opens the app as whoever stayed logged in
    func open() async {
        phase = .opening
        // Not at launch: iPhone can launch the app before it's unlocked, when neither of them can be read
        SavedLogin.forgetAfterReinstall()
        guard let cookie = SavedLogin.read() else { return phase = .loggedOut }
        do {
            try finish(await api.refresh(cookie: cookie))
        } catch let error as ApiError where error.status == 401 {
            SavedLogin.save(nil)
            phase = .loggedOut
        } catch {
            // No signal, or the server is down: they're still logged in
            phase = .noAnswer(error.localizedDescription)
        }
    }

    // Returns the challenge to answer with a code when two-factor is on
    func logIn(email: String, password: String, remember: Bool, captcha: String) async throws -> String? {
        try signedIn(await api.login(email: email, password: password, remember: remember, captcha: captcha))
    }

    // The same, with Apple or Google in place of the password
    func logIn(with proof: SocialProof, remember: Bool, reactivate: Bool = false, password: String? = nil) async throws -> String? {
        try signedIn(await api.social(proof, remember: remember, reactivate: reactivate, password: password))
    }

    func enterCode(_ code: String, challenge: String, remember: Bool) async throws {
        _ = try signedIn(await api.verify(challenge: challenge, code: code, remember: remember))
    }

    // The API logs the member out on every device, as the website does
    func logOut() async throws {
        try await authorized { try await api.logout(token: $0) }
        forget()
    }

    func loadName() async {
        if let account = try? await authorized({ try await api.account(token: $0) }) { firstName = account.firstName }
    }

    // The token lasts an hour. A 401 comes before the API does anything, so sending it again is safe
    private func authorized<T>(_ call: (String) async throws -> T) async throws -> T {
        do {
            return try await call(token)
        } catch let error as ApiError where error.status == 401 {
            do {
                guard let cookie = SavedLogin.read() else { throw error }
                try finish(await api.refresh(cookie: cookie))
            } catch let error as ApiError where error.status == 401 {
                forget()
                throw error
            }
            return try await call(token)
        }
    }

    private func signedIn(_ login: (LoginAnswer, String?)) throws -> String? {
        let (answer, cookie) = login
        if let challenge = answer.challenge { return challenge }
        try finish(answer)
        SavedLogin.save(cookie)
        return nil
    }

    private func finish(_ answer: LoginAnswer) throws {
        guard let accessToken = answer.accessToken else { throw ApiError.unreadable }
        token = accessToken
        phase = .loggedIn
    }

    private func forget() {
        SavedLogin.save(nil)
        token = ""
        firstName = ""
        phase = .loggedOut
    }
}

// The "Stay logged in" token, in the Keychain: encrypted, and never copied to another phone or a backup
enum SavedLogin {
    private static let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword,
        kSecAttrService: "app.repnetic.login",
        kSecAttrAccount: "refresh",
    ]

    // The Keychain outlives the app: deleted and installed again, it must not open as whoever had it before
    static func forgetAfterReinstall() {
        guard !UserDefaults.standard.bool(forKey: "opened") else { return }
        save(nil)
        UserDefaults.standard.set(true, forKey: "opened")
    }

    static func read() -> String? {
        var found: CFTypeRef?
        let query = item.merging([kSecReturnData: true]) { $1 }
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    static func save(_ value: String?) {
        SecItemDelete(item as CFDictionary)
        guard let value else { return }
        let new = item.merging([
            kSecValueData: Data(value.utf8),
            kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]) { $1 }
        SecItemAdd(new as CFDictionary, nil)
    }
}
