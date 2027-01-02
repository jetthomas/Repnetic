import Foundation
import Testing
@testable import Repnetic

// Answers the app's requests in place of the API. nil: no signal
private final class Stand: URLProtocol {
    nonisolated(unsafe) static var answer: (URLRequest) -> (Int, String)? = { _ in nil }
    nonisolated(unsafe) static var asked: [String] = []

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        let sent = request.value(forHTTPHeaderField: "Authorization") ?? request.value(forHTTPHeaderField: "Cookie") ?? ""
        Self.asked.append("\(request.url!.lastPathComponent) \(sent)")
        guard let (status, body) = Self.answer(request) else {
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
            return
        }
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: ["Set-Cookie": "refresh=cookie2; Path=/"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

// One at a time: they share the stand-in and the phone's Keychain
@Suite(.serialized) final class LogOutTests {
    private let before = SavedLogin.read()
    private let token = "a.\(Data(#"{"sub":"7"}"#.utf8).base64EncodedString()).c"
    private var login: String { #"{"accessToken":"\#(token)"}"# }
    private let session: Session

    init() {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [Stand.self]
        config.httpShouldSetCookies = false
        session = Session(api: Api(urlSession: URLSession(configuration: config)))
        Stand.asked = []
        SavedLogin.save(nil, as: .owed)
    }

    deinit {
        SavedLogin.save(before)
        SavedLogin.save(nil, as: .owed)
    }

    private func logIn() async throws {
        Stand.answer = { [login] _ in (200, login) }
        _ = try await session.logIn(email: "a@b.co", password: "x", remember: true, captcha: "")
        Stand.asked = []
    }

    @Test func withNoSignalItLogsOutAtOnceAndTellsTheServerLater() async throws {
        try await logIn()
        #expect(SavedLogin.read() == "cookie2")
        Stand.answer = { _ in nil }
        session.logOut()
        #expect(session.phase == .loggedOut)
        #expect(SavedLogin.read() == nil) // the next opening asks who it is
        await session.ending?.value
        #expect(SavedLogin.read(.owed) == "cookie2")

        // Back in the app, over an hour later, with signal
        Stand.asked = []
        Stand.answer = { [login] in $0.url!.lastPathComponent == "refresh" ? (200, login) : $0.value(forHTTPHeaderField: "Authorization") == "Bearer " ? (401, "") : (200, "") }
        session.endOwed()
        await session.ending?.value
        #expect(Stand.asked == ["logout Bearer ", "refresh refresh=cookie2", "logout Bearer \(token)"])
        #expect(SavedLogin.read(.owed) == nil)
        #expect(session.phase == .loggedOut) // told, not logged in again
    }

    @Test func aServerThatIsDownHearsItLaterAndASessionAlreadyOverIsDone() async throws {
        try await logIn()
        Stand.answer = { _ in (502, "") }
        session.logOut()
        await session.ending?.value
        #expect(SavedLogin.read(.owed) == "cookie2")
        Stand.answer = { _ in (401, "") }
        session.endOwed()
        await session.ending?.value
        #expect(SavedLogin.read(.owed) == nil)
    }

    // It ends every session the member has, so it would end the new one too
    @Test func aLogOutStillOwedIsDroppedWhenSomeoneLogsIn() async throws {
        try await logIn()
        Stand.answer = { _ in nil }
        session.logOut()
        await session.ending?.value
        try await logIn()
        #expect(SavedLogin.read(.owed) == nil)
        session.endOwed()
        await session.ending?.value
        #expect(Stand.asked.isEmpty)
        #expect(session.phase == .loggedIn)
    }
}
