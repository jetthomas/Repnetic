import Foundation

struct ApiError: LocalizedError {
    var status: Int? // nil: no answer at all
    var message: String
    var errorDescription: String? { message }

    // The API answered, but not with what it should have
    static let unreadable = ApiError(message: String(localized: "Something went wrong. Try again."))
}

struct LoginAnswer: Decodable {
    var accessToken: String?
    var challenge: String? // two-factor is on: answer it with a code
    var isAdmin: Bool?
    var twoFactor: Bool?
}

struct Account: Codable, Equatable {
    var firstName, lastName: String?
    var email: String
    var plus: Bool
    var ageChecked: Bool
    var privacyAccepted: String? // the date of the policy they last accepted
    var membershipStatus: String? // Stripe's word for it
    var membershipEndsAt: Date?
    var avatar: String? // a square JPEG, as base64
    var hasPassword: Bool? // false: joined with Apple or Google and never set one
    var logins: [String]? // "apple", "google"
    var marketing: Bool?
    var language: String? // "de". nil: none picked yet
    var isCoach, hasPt, pastPt: Bool? // a PT, has one now, and had one whose messages are still here

    var name: String { [firstName, lastName].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ") }
}

// What the API asks for before it changes the email or closes the account: the password, or a fresh Apple or Google
// sign-in from a member who has none
struct Confirmation: Encodable {
    var password: String?
    var provider: Provider?
    var idToken: String?
    var email: String? // the new one, when that's what changes
}

// The calls to the Rust API. The "Stay logged in" cookie is handled by hand, not by the phone's cookie
// store, so it can live in the Keychain (Session.swift)
struct Api {
    var urlSession: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 20
        return URLSession(configuration: config)
    }()

    // The answer, and the "Stay logged in" cookie that came with it (nil: not staying logged in)
    func login(email: String, password: String, remember: Bool, captcha: String) async throws -> (LoginAnswer, String?) {
        struct Body: Encodable { let email, password: String; let remember: Bool; let captcha: String }
        return try await signIn("/auth/login", Body(email: email, password: password, remember: remember, captcha: captcha))
    }

    func verify(challenge: String, code: String, remember: Bool) async throws -> (LoginAnswer, String?) {
        struct Body: Encodable { let challenge, code: String; let remember: Bool }
        return try await signIn("/auth/2fa/verify", Body(challenge: challenge, code: code, remember: remember))
    }

    // password: the account's, to add this sign-in to it. reactivate: switches a deactivated account back on
    func social(_ proof: SocialProof, remember: Bool, reactivate: Bool, password: String?) async throws -> (LoginAnswer, String?) {
        struct Body: Encodable {
            let proof: SocialProof, remember, reactivate: Bool, password: String?
            enum Key: CodingKey { case remember, reactivate, password }

            func encode(to encoder: Encoder) throws {
                try proof.encode(to: encoder)
                var more = encoder.container(keyedBy: Key.self)
                try more.encode(remember, forKey: .remember)
                try more.encode(reactivate, forKey: .reactivate)
                try more.encodeIfPresent(password, forKey: .password)
            }
        }
        return try await signIn("/auth/social", Body(proof: proof, remember: remember, reactivate: reactivate, password: password))
    }

    // Logs every other device out. This one gets a new token, and a new cookie if it had one
    func changePassword(_ current: String, to new: String, token: String, cookie: String?) async throws -> (LoginAnswer, String?) {
        struct Body: Encodable { let current, new: String }
        return try await signIn("/auth/password", Body(current: current, new: new), token: token, cookie: cookie)
    }

    // Before anyone is logged in, with no answer to read
    func post(_ path: String, _ body: some Encodable) async throws {
        var request = request("POST", path)
        request.httpBody = try JSONEncoder().encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        _ = try await send(request)
    }

    // A fresh access token, which lasts an hour. A short wait: opening the app waits on it
    func refresh(cookie: String) async throws -> LoginAnswer {
        var request = request("POST", "/auth/refresh")
        request.setValue("refresh=\(cookie)", forHTTPHeaderField: "Cookie")
        request.timeoutInterval = 6
        return try Self.read(await send(request).0)
    }

    func logout(token: String) async throws {
        _ = try await send(request("POST", "/auth/logout", token: token))
    }

    // Ends the session, so its token and cookie stop working. false: no answer, so there may still be one to end
    func end(token: String, cookie: String?) async -> Bool {
        do {
            do { try await logout(token: token) } catch let error as ApiError where error.status == 401 {
                // Over an hour old: the cookie gives a fresh one
                guard let cookie, let fresh = try await refresh(cookie: cookie).accessToken else { throw error }
                try await logout(token: fresh)
            }
            return true
        } catch {
            return (error as? ApiError)?.status == 401 // there's none left
        }
    }

    func get(_ path: String, token: String, timeout: TimeInterval = 20) async throws -> Data {
        var request = request("GET", path, token: token)
        request.timeoutInterval = timeout
        return try await send(request).0
    }

    func send(_ method: String, _ path: String, _ json: Data?, token: String) async throws -> Data {
        var request = request(method, path, token: token)
        if let json {
            request.httpBody = json
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return try await send(request).0
    }

    private func signIn(_ path: String, _ body: some Encodable, token: String? = nil, cookie: String? = nil) async throws -> (LoginAnswer, String?) {
        var request = request("POST", path, token: token)
        if let cookie { request.setValue("refresh=\(cookie)", forHTTPHeaderField: "Cookie") }
        request.httpBody = try JSONEncoder().encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await send(request)
        return (try Self.read(data), Self.refreshCookie(in: response))
    }

    private func request(_ method: String, _ path: String, token: String? = nil) -> URLRequest {
        var request = URLRequest(url: URL(string: Config.api.absoluteString + path)!)
        request.httpMethod = method
        // Its messages come back in the app's language
        request.setValue(Words.language, forHTTPHeaderField: "X-Language")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        return request
    }

    private func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        guard let (data, response) = try? await urlSession.data(for: request), let http = response as? HTTPURLResponse else {
            throw ApiError(message: String(localized: "Couldn't connect. Check your internet and try again."))
        }
        guard (200..<300).contains(http.statusCode) else { throw Self.error(data, http) }
        return (data, http)
    }

    // The API's errors are plain text meant for the member. Anything else isn't a message: the web page
    // Cloudflare answers with when the API is down
    private static func error(_ data: Data, _ response: HTTPURLResponse) -> ApiError {
        let isOurs = response.value(forHTTPHeaderField: "Content-Type")?.hasPrefix("text/plain") == true
        let text = String(decoding: data, as: UTF8.self)
        let message = isOurs && !text.isEmpty ? text
            : response.statusCode >= 500 ? String(localized: "Repnetic's server isn't answering. Try again in a minute.")
            : ApiError.unreadable.message
        return ApiError(status: response.statusCode, message: message)
    }

    private static func refreshCookie(in response: HTTPURLResponse) -> String? {
        let headers = response.allHeaderFields as? [String: String] ?? [:]
        let value = HTTPCookie.cookies(withResponseHeaderFields: headers, for: response.url ?? Config.api)
            .first { $0.name == "refresh" }?.value
        return value?.isEmpty == false ? value : nil // empty: the API is clearing it
    }

    static func json(_ body: some Encodable) throws -> Data {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        return try encoder.encode(body)
    }

    static func read<T: Decodable>(_ data: Data) throws -> T {
        let decoder = JSONDecoder()
        // With or without a fraction of a second: .iso8601 refuses one on iOS 18, and another device may have sent it
        decoder.dateDecodingStrategy = .custom { try Date.fromApi($0.singleValueContainer().decode(String.self)) }
        guard let value = try? decoder.decode(T.self, from: data) else { throw ApiError.unreadable }
        return value
    }
}

extension Date {
    static func fromApi(_ text: String) throws -> Date {
        try Date(text, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: text.contains(".")).timeZone(separator: .omitted))
    }
}
