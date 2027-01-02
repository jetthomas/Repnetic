import Foundation
import Observation
import Security

// Who's logged in. The access token is only ever in memory; the 30-day one is in the Keychain
@Observable
final class Session {
    enum Phase: Equatable { case opening, noAnswer(String), loggedOut, loggedIn }

    private(set) var phase = Phase.opening
    private(set) var account: Account? // nil until it has loaded for the first time
    private(set) var userId = ""
    private(set) var isAdmin = false
    private(set) var twoFactor = false
    var notice = "" // what just happened to the account, said on the log in screen
    private var token = ""
    private var photoIsNew = false // loaded since the app opened, so it isn't downloaded again each time
    private let api: Api
    private(set) var ending: Task<Void, Never>? // telling the server about a log out

    init(api: Api = Api()) { self.api = api }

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
            // No signal, or the server is down: they're still logged in, and a workout goes on without it
            guard let kept = Kept.read(KeptAccount.self, "account") else { return phase = .noAnswer(error.localizedDescription) }
            userId = kept.userId
            account = kept.account
            phase = .loggedIn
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

    // The API answers the same for an email that already has an account: only the email it sends differs
    func signUp(first: String, last: String, email: String, password: String, born: String, marketing: Bool, captcha: String) async throws {
        struct Body: Encodable { let firstName, lastName, email, password, birthDate: String, marketing: Bool, captcha: String }
        try await api.post("/auth/register", Body(firstName: first, lastName: last, email: email, password: password, birthDate: born, marketing: marketing, captcha: captcha))
    }

    func forgotPassword(email: String, captcha: String) async throws {
        try await api.post("/auth/forgot", ["email": email, "captcha": captcha])
    }

    func reactivate(email: String, password: String, captcha: String) async throws {
        try await api.post("/auth/reactivate", ["email": email, "password": password, "captcha": captcha])
    }

    // The API logs the member out on every device, as the website does. This phone is logged out
    // at once, and the server hears it now or, with no signal, later
    func logOut() {
        let last = token
        if let cookie = SavedLogin.read() { SavedLogin.save(cookie, as: .owed) }
        forget()
        endOwed(last)
    }

    // On each return to the app too
    func endOwed(_ token: String = "") {
        let cookie = SavedLogin.read(.owed)
        guard cookie != nil || !token.isEmpty else { return }
        ending?.cancel()
        ending = Task {
            if await api.end(token: token, cookie: cookie), !Task.isCancelled { SavedLogin.save(nil, as: .owed) }
        }
    }

    func loadAccount() async throws {
        let had = photoIsNew, who = userId
        var account: Account = try await get(had ? "/account?photo=false" : "/account")
        guard userId == who else { return } // logged out meanwhile: it isn't the next member's
        if had || photoIsNew { account.avatar = self.account?.avatar } // one picked meanwhile is newer
        photoIsNew = true
        keep(account)
        await tellLanguage()
    }

    // The app's language is picked in the phone's Settings. The website, and the emails they get, follow a new one here
    private func tellLanguage() async {
        let kept = UserDefaults.standard, known = kept.string(forKey: "language"), now = Words.language
        if known != nil || account?.language == nil, now != known ?? "en" {
            guard (try? await send("PUT", "/account/language", ["language": now])) != nil else { return } // again next time
            change { $0.language = now }
        }
        kept.set(now, forKey: "language")
    }

    // MARK: Changing the account

    private func change(_ edit: (inout Account) -> Void) {
        guard var account else { return }
        edit(&account)
        keep(account)
    }

    // A square JPEG. nil takes it off
    func savePhoto(_ photo: Data?) async throws {
        let image = photo?.base64EncodedString()
        if let image { try await send("PUT", "/account/avatar", ["image": image]) } else { try await delete("/account/avatar") }
        photoIsNew = true
        change { $0.avatar = image }
    }

    func saveName(first: String, last: String) async throws {
        try await send("PUT", "/account/name", ["firstName": first, "lastName": last])
        change { ($0.firstName, $0.lastName) = (first, last) }
    }

    // Shown at once, and back if it can't be saved
    func saveMarketing(_ on: Bool) async throws {
        change { $0.marketing = on }
        do { try await send("PUT", "/account/marketing", ["on": on]) } catch {
            change { $0.marketing = !on }
            throw error
        }
    }

    func changePassword(_ current: String, to new: String) async throws {
        let (answer, cookie) = try await authorized { try await api.changePassword(current, to: new, token: $0, cookie: SavedLogin.read()) }
        try finish(answer)
        if let cookie { SavedLogin.save(cookie) }
    }

    // The key to add to an authenticator app
    func startTwoFactor(password: String) async throws -> String {
        struct Setup: Decodable { var secret: String }
        return (try Api.read(await send("POST", "/auth/2fa/setup", ["password": password])) as Setup).secret
    }

    // The recovery codes, which are never shown again. It logs the member out everywhere, so the saved log in is over too:
    // the new token lasts until they've kept the codes, and `end`
    func confirmTwoFactor(code: String) async throws -> [String] {
        struct Done: Decodable { var codes: [String], accessToken: String }
        let done: Done = try Api.read(await send("POST", "/auth/2fa/confirm", ["code": code]))
        token = done.accessToken
        SavedLogin.save(nil)
        return done.codes
    }

    func turnOffTwoFactor(password: String, code: String) async throws {
        try await send("POST", "/auth/2fa/disable", ["password": password, "code": code])
        end(String(localized: "Two-factor is off. Log in again."))
    }

    // `forGood`: deletes it and everything in it, on this phone too. Else it's only switched off
    func close(_ proof: Confirmation, forGood: Bool) async throws {
        try await send("DELETE", forGood ? "/auth/erase" : "/auth/delete", proof)
        if forGood { Kept.removeAll(of: userId) }
        end(forGood ? String(localized: "Your account and all its data are deleted.") : String(localized: "Your account is deactivated."))
    }

    // Already logged out on the server: back to the log in screen, which says why
    func end(_ why: String) {
        forget()
        notice = why
    }

    // Their PT ended, or the last of an old one's messages went: known before the account loads again
    func coached(hasPt: Bool, pastPt: Bool) { change { ($0.hasPt, $0.pastPt) = (hasPt, pastPt) } }

    func saveBirthDate(_ date: String) async throws {
        try await send("PUT", "/account/birth-date", ["birthDate": date])
        change { $0.ageChecked = true }
    }

    func acceptPrivacy(_ version: String) async throws {
        try await send("PUT", "/account/privacy", ["version": version])
        change { $0.privacyAccepted = version }
    }

    func get<T: Decodable>(_ path: String, timeout: TimeInterval = 20) async throws -> T {
        try Api.read(await authorized { try await api.get(path, token: $0, timeout: timeout) })
    }

    @discardableResult func send(_ method: String, _ path: String, _ body: some Encodable) async throws -> Data {
        let body = try Api.json(body)
        return try await authorized { try await api.send(method, path, body, token: $0) }
    }

    func delete(_ path: String) async throws {
        _ = try await authorized { try await api.send("DELETE", path, nil, token: $0) }
    }

    private struct KeptAccount: Codable { var userId: String, account: Account }

    private func keep(_ account: Account) {
        self.account = account
        // Only for someone who stays logged in: nobody else can open the app without signal
        if SavedLogin.read() != nil { Kept.write(KeptAccount(userId: userId, account: account), "account") }
    }

    // The token lasts an hour. A 401 comes before the API does anything, so sending it again is safe
    private func authorized<T>(_ call: @MainActor (String) async throws -> T) async throws -> T {
        let who = userId
        do {
            return try await call(token)
        } catch let error as ApiError where error.status == 401 {
            do {
                guard let cookie = SavedLogin.read() else { throw error }
                let answer = try await api.refresh(cookie: cookie)
                guard userId == who else { throw error } // logged out meanwhile: never send this as someone else
                try finish(answer)
            } catch let error as ApiError where error.status == 401 {
                if userId == who { forget() }
                throw error
            }
            return try await call(token)
        }
    }

    private func signedIn(_ login: (LoginAnswer, String?)) throws -> String? {
        let (answer, cookie) = login
        if let challenge = answer.challenge { return challenge }
        // A log out still owed would end this new session too
        ending?.cancel()
        SavedLogin.save(nil, as: .owed)
        try finish(answer)
        SavedLogin.save(cookie)
        return nil
    }

    private func finish(_ answer: LoginAnswer) throws {
        guard let accessToken = answer.accessToken, let id = Self.userId(in: accessToken) else { throw ApiError.unreadable }
        if id != userId {
            let kept = Kept.read(KeptAccount.self, "account")
            account = kept?.userId == id ? kept?.account : nil
            photoIsNew = false
        }
        userId = id
        token = accessToken
        if let on = answer.isAdmin { isAdmin = on }
        if let on = answer.twoFactor { twoFactor = on }
        notice = ""
        Door.isKnown()
        phase = .loggedIn
    }

    // The member's id, in the middle part of the token: base64url JSON
    private static func userId(in token: String) -> String? {
        struct Claims: Decodable { var sub: String }
        let parts = token.split(separator: ".")
        guard parts.count == 3 else { return nil }
        var text = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        text += String(repeating: "=", count: (4 - text.count % 4) % 4)
        guard let data = Data(base64Encoded: text), let claims = try? JSONDecoder().decode(Claims.self, from: data) else { return nil }
        return claims.sub
    }

    private func forget() {
        SavedLogin.save(nil)
        Kept.remove("account")
        token = ""
        userId = ""
        account = nil
        phase = .loggedOut
    }
}

// The "Stay logged in" token, in the Keychain: encrypted, and never copied to another phone or a backup
enum SavedLogin {
    // owed: one they logged out of with no signal, kept only to tell the server. It never logs anyone in
    enum Kind: String { case refresh, owed }

    private static func item(_ kind: Kind) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "app.repnetic.login", kSecAttrAccount: kind.rawValue]
    }

    // The Keychain outlives the app: deleted and installed again, it must not open as whoever had it before
    static func forgetAfterReinstall() {
        guard !UserDefaults.standard.bool(forKey: "opened") else { return }
        save(nil)
        UserDefaults.standard.set(true, forKey: "opened")
    }

    static func read(_ kind: Kind = .refresh) -> String? {
        var found: CFTypeRef?
        let query = item(kind).merging([kSecReturnData: true]) { $1 }
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(decoding: data, as: UTF8.self)
    }

    static func save(_ value: String?, as kind: Kind = .refresh) {
        SecItemDelete(item(kind) as CFDictionary)
        guard let value else { return }
        let new = item(kind).merging([
            kSecValueData: Data(value.utf8),
            kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]) { $1 }
        SecItemAdd(new as CFDictionary, nil)
    }
}
