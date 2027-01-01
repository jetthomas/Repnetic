import AuthenticationServices
import CryptoKit
import SwiftUI

// Sign in with Apple or Google. Each asks who they are on its own sheet and gives a proof of it, which the
// API checks and answers like a password log in (gym-api/src/social.rs)
enum Provider: String, Encodable, CaseIterable {
    case apple, google

    var name: String { self == .apple ? "Apple" : "Google" }

    // The ones that are set up (Config.swift), Apple's first
    static let ready = allCases.filter { $0 == .apple ? Config.appleSignIn : !Config.googleClientId.isEmpty }
}

struct SocialProof: Encodable {
    var provider: Provider
    var idToken: String
    // Apple only: a one-time code, and the name, which it gives the first time only
    var code: String?
    var firstName: String?
    var lastName: String?
}

struct SocialSignIn {
    let appleSheet: AuthorizationController
    let browser: WebAuthenticationSession

    // nil: they closed the sheet
    func proof(from provider: Provider) async throws -> SocialProof? {
        do {
            return try await provider == .apple ? apple() : google()
        } catch ASAuthorizationError.canceled, ASWebAuthenticationSessionError.canceledLogin {
            return nil
        } catch {
            throw ApiError(message: String(localized: "\(provider.name) sign-in didn't work. Try again."))
        }
    }

    private func apple() async throws -> SocialProof {
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        guard case .appleID(let person) = try await appleSheet.performRequest(request),
            let token = person.identityToken, let code = person.authorizationCode
        else { throw ApiError.unreadable }
        return SocialProof(
            provider: .apple, idToken: String(decoding: token, as: UTF8.self), code: String(decoding: code, as: UTF8.self),
            firstName: person.fullName?.givenName, lastName: person.fullName?.familyName)
    }

    // Google's steps for iPhone apps: its sign-in page answers with a code, swapped here for the proof. Only
    // this phone can swap it, as only this phone has the verifier
    private func google() async throws -> SocialProof? {
        let scheme = Config.googleClientId.split(separator: ".").reversed().joined(separator: ".")
        let verifier = Self.base64Url(SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) })
        var page = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        page.queryItems = [
            .init(name: "client_id", value: Config.googleClientId),
            .init(name: "redirect_uri", value: "\(scheme):/signin"),
            .init(name: "response_type", value: "code"),
            .init(name: "scope", value: "openid email profile"),
            .init(name: "code_challenge", value: Self.base64Url(Data(SHA256.hash(data: Data(verifier.utf8))))),
            .init(name: "code_challenge_method", value: "S256"),
            .init(name: "prompt", value: "select_account"), // or it goes straight in as whoever was last
        ]
        let answer = URLComponents(url: try await browser.authenticate(using: page.url!, callbackURLScheme: scheme), resolvingAgainstBaseURL: false)
        func value(_ name: String) -> String? { answer?.queryItems?.first { $0.name == name }?.value }
        if value("error") == "access_denied" { return nil } // they pressed Cancel on Google's page

        var form = URLComponents()
        form.queryItems = [
            .init(name: "client_id", value: Config.googleClientId),
            .init(name: "redirect_uri", value: "\(scheme):/signin"),
            .init(name: "grant_type", value: "authorization_code"),
            .init(name: "code", value: value("code")),
            .init(name: "code_verifier", value: verifier),
        ]
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.httpBody = form.percentEncodedQuery.map { Data($0.utf8) }
        struct Tokens: Decodable { let id_token: String }
        let tokens = try JSONDecoder().decode(Tokens.self, from: await URLSession.shared.data(for: request).0)
        return SocialProof(provider: .google, idToken: tokens.id_token)
    }

    private static func base64Url(_ data: Data) -> String {
        data.base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
    }
}

// "Continue with Apple" and "Continue with Google", for the ones that are set up
struct SocialButtons: View {
    var first = false // over the boxes, not under them
    let pick: (Provider) -> Void

    var body: some View {
        if !Provider.ready.isEmpty {
            VStack(spacing: 8) {
                if !first { or("or") }
                ForEach(Provider.ready, id: \.self) { provider in
                    Button { pick(provider) } label: {
                        HStack(spacing: 8) {
                            // Apple asks for its solid button; Google's is an outline
                            if provider == .apple { Image(systemName: "apple.logo") } else { Image(.google) }
                            Text("Continue with \(provider.name)")
                        }
                    }
                    .buttonStyle(MainButton(outline: provider == .google))
                }
                if first { or("or use your email").padding(.top, 8) }
            }
            .padding(.top, first ? 0 : 16)
        }
    }

    private func or(_ words: LocalizedStringKey) -> some View {
        HStack(spacing: 12) {
            line
            Text(words).archivo(14).foregroundStyle(Color.quiet).fixedSize()
            line
        }
    }

    private var line: some View { Color.fieldEdge.frame(height: 1).accessibilityHidden(true) }
}
