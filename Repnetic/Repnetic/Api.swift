import Foundation

struct ApiError: LocalizedError {
    var status: Int? // nil: no answer at all
    var message: String
    var errorDescription: String? { message }

    // The API answered, but not with what it should have
    static let unreadable = ApiError(message: "Something went wrong. Try again.")
}

struct LoginAnswer: Decodable {
    var accessToken: String?
    var challenge: String? // two-factor is on: answer it with a code
}

struct Account: Decodable {
    var firstName: String
}

// The calls to the Rust API. The "Stay logged in" cookie is handled by hand, not by the phone's cookie
// store, so it can live in the Keychain (Session.swift)
struct Api {
    private let urlSession: URLSession = {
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

    func account(token: String) async throws -> Account {
        try Self.read(await send(request("GET", "/account?photo=false", token: token)).0)
    }

    private func signIn(_ path: String, _ body: some Encodable) async throws -> (LoginAnswer, String?) {
        var request = request("POST", path)
        request.httpBody = try JSONEncoder().encode(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await send(request)
        return (try Self.read(data), Self.refreshCookie(in: response))
    }

    private func request(_ method: String, _ path: String, token: String? = nil) -> URLRequest {
        var request = URLRequest(url: URL(string: Config.api.absoluteString + path)!)
        request.httpMethod = method
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        return request
    }

    private func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        guard let (data, response) = try? await urlSession.data(for: request), let http = response as? HTTPURLResponse else {
            throw ApiError(message: "Couldn't connect. Check your internet and try again.")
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
            : response.statusCode >= 500 ? "Repnetic's server isn't answering. Try again in a minute."
            : ApiError.unreadable.message
        return ApiError(status: response.statusCode, message: message)
    }

    private static func refreshCookie(in response: HTTPURLResponse) -> String? {
        let headers = response.allHeaderFields as? [String: String] ?? [:]
        let value = HTTPCookie.cookies(withResponseHeaderFields: headers, for: response.url ?? Config.api)
            .first { $0.name == "refresh" }?.value
        return value?.isEmpty == false ? value : nil // empty: the API is clearing it
    }

    private static func read<T: Decodable>(_ data: Data) throws -> T {
        guard let value = try? JSONDecoder().decode(T.self, from: data) else { throw ApiError.unreadable }
        return value
    }
}
