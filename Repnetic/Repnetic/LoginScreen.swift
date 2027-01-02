import AuthenticationServices
import SwiftUI

struct LoginScreen: View {
    private enum Box: Hashable { case email, password, shownPassword, code }

    @Environment(Session.self) private var session
    @Environment(Door.self) private var door
    @Environment(\.authorizationController) private var appleSheet
    @Environment(\.webAuthenticationSession) private var browser
    @State private var emailSettled = false // they've stopped typing it, so its error can show
    @State private var password = ""
    @State private var showPassword = false
    @State private var remember = true
    @State private var code = ""
    @State private var usingRecovery = false
    @State private var message = ""
    @State private var deactivated = false
    @State private var reactivating = false
    @State private var forgetting = false
    @State private var sentLink = false // to a forgotten password
    // An Apple or Google sign-in to send again: once they've said to reactivate, or typed the password of
    // the account it's being added to
    @State private var waiting: SocialProof?
    @State private var tried = false // a box's error shows once they've tried to send it
    @State private var loading = false
    @State private var check = RobotCheck()
    @FocusState private var focus: Box?

    private var email: String { door.email }
    private var challenge: String? {
        get { door.challenge }
        nonmutating set { door.challenge = newValue }
    }

    var body: some View {
        @Bindable var door = door
        ScrollViewReader { scroll in
            ScrollView {
                VStack(spacing: 0) {
                    if challenge == nil { passwordForm } else { codeForm }
                }
                .padding(.vertical, 40)
                .padding(.horizontal, 28)
                .panel()
                .frame(maxWidth: 432)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .defaultScrollAnchor(.center, for: .alignment)
            .onChange(of: message) {
                guard !message.isEmpty else { return }
                AccessibilityNotification.Announcement(message).post()
                withAnimation(.move) { scroll.scrollTo(check.asking && challenge == nil ? "check" : "message") }
            }
        }
        .background(Color.page)
        .sheet(isPresented: $forgetting, onDismiss: {
            if sentLink { session.notice = String(localized: "Chosen your new password? Log in with it here.") }
        }) { ForgotSheet(email: $door.email) { sentLink = true } }
    }

    // MARK: Email and password

    @ViewBuilder private var passwordForm: some View {
        Brand().padding(.bottom, 8)
        if !session.notice.isEmpty { Text(verbatim: session.notice).archivo(15, weight: 500).foregroundStyle(Color.right).multilineTextAlignment(.center).padding(.top, 8).padding(.bottom, 16) }
        Text("Log your workouts and calories, and see your progress.")
            .archivo(15).foregroundStyle(Color.quiet).multilineTextAlignment(.center).padding(.bottom, 24)
        PlateDots().padding(.bottom, 16)
        title("Log in")

        field("Email address", .email, error: LoginRules.emailError(email), settled: emailSettled) {
            TextField("", text: Bindable(door).email, prompt: Text(verbatim: "name@example.com").foregroundStyle(Color.quiet))
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.next)
                .focused($focus, equals: .email)
                .onSubmit { focus = passwordBox }
                .accessibilityLabel("Email address")
                .accessibilityHint(tried || emailSettled ? LoginRules.emailError(email) ?? "" : "")
                .accessibilityIdentifier("email")
        }
        .settling($emailSettled, text: email, focused: focus == .email, error: LoginRules.emailError(email))

        passwordField

        Toggle("Stay logged in for 30 days", isOn: $remember)
            .archivo(15, weight: 500).foregroundStyle(Color.quiet).tint(Color.plateRed)
            .padding(.top, 8).padding(.bottom, 24)

        errorMessage
        if deactivated, let waiting {
            Button("Reactivate account") { send { try await logIn(with: waiting, reactivate: true) } }.buttonStyle(TextButton())
        } else if deactivated || reactivating {
            Button(reactivating ? "Reactivating…" : "Reactivate account", action: reactivate).buttonStyle(TextButton()).disabled(loading)
        } else if let waiting {
            Button("Add \(waiting.provider.name) and log in", action: sendPassword)
                .buttonStyle(TextButton()).disabled(password.isEmpty)
        }

        Button(loading && !reactivating ? "Logging in…" : "Log in", action: logIn).buttonStyle(MainButton()).disabled(loading)
        SocialButtons(pick: signIn).disabled(loading)

        Button("New here? Create an account") { door(.create) }
            .buttonStyle(TextButton()).disabled(loading).padding(.top, 8)
        LegalLine(text: "By continuing, you agree to our [Terms](https://repnetic.app/terms) and [Privacy policy](https://repnetic.app/privacy).").padding(.top, 8)

        RobotCheckBox(check: check).padding(.top, check.asking ? 24 : 0).id("check")
    }

    @ViewBuilder private var passwordField: some View {
        field("Password", passwordBox, error: LoginRules.passwordError(password)) {
            HStack(spacing: 0) {
                // Both boxes stay, one of them unseen: iPhone offers to save the password when the hidden
                // kind goes away, as it takes that for a log in that worked
                ZStack {
                    passwordInput(SecureField("", text: $password), .password, seen: !showPassword)
                    passwordInput(TextField("", text: $password), .shownPassword, seen: showPassword)
                }
                Button {
                    showPassword.toggle()
                    if focus == .password || focus == .shownPassword { focus = passwordBox } // keeps the keyboard up
                } label: {
                    Image(systemName: showPassword ? "eye.slash" : "eye")
                        .font(.system(size: 17)) // fixed, as the largest text would push it out of the box
                        .foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                }
                .accessibilityLabel(showPassword ? "Hide password" : "Show password")
                .padding(.trailing, -16)
            }
        }
        Button("Forgot password?") {
            (focus, sentLink) = (nil, false)
            forgetting = true
        }
            .buttonStyle(TextButton()).disabled(loading).frame(maxWidth: .infinity, alignment: .trailing)
    }

    private var passwordBox: Box { showPassword ? .shownPassword : .password }

    private func passwordInput(_ input: some View, _ box: Box, seen: Bool) -> some View {
        input
            .textContentType(.password)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .submitLabel(.go)
            .focused($focus, equals: box)
            .onSubmit(sendPassword)
            .accessibilityLabel("Password")
            .accessibilityHint(tried ? LoginRules.passwordError(password) ?? "" : "")
            .accessibilityIdentifier("password")
            .opacity(seen ? 1 : 0)
            .allowsHitTesting(seen)
            .accessibilityHidden(!seen)
    }

    // MARK: Two-factor code

    @ViewBuilder private var codeForm: some View {
        title("Enter your code")
        let label: LocalizedStringKey = usingRecovery ? "Recovery code" : "6-digit code from your authenticator app"
        field(label, .code, error: LoginRules.codeError(code, recovery: usingRecovery)) {
            TextField("", text: $code)
                .textContentType(usingRecovery ? nil : .oneTimeCode)
                .keyboardType(usingRecovery ? .asciiCapable : .numberPad)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .multilineTextAlignment(.center)
                .tracking(6)
                .focused($focus, equals: .code)
                .onSubmit(enterCode)
                .onChange(of: code) {
                    let clean = LoginRules.cleanCode(code, recovery: usingRecovery)
                    if clean != code { code = clean }
                    if !code.isEmpty { message = "" }
                }
                .accessibilityLabel(label)
                .accessibilityHint(tried ? LoginRules.codeError(code, recovery: usingRecovery) ?? "" : "")
                .accessibilityIdentifier("code")
                .id(usingRecovery) // a new box, or the number pad would stay up for a code with letters
        }
        .onAppear { focus = .code }
        Button(usingRecovery ? "Use a code from your app" : "Use a recovery code") {
            usingRecovery.toggle()
            code = ""
            tried = false
            message = ""
            Task { focus = .code } // once the new box is there
        }
        .buttonStyle(TextButton()).disabled(loading).frame(maxWidth: .infinity, alignment: .trailing).padding(.bottom, 16)

        errorMessage
        Button(loading ? "Checking…" : "Enter code", action: enterCode).buttonStyle(MainButton()).disabled(loading)
        Button("Back") { backToPassword(message: "") }.buttonStyle(TextButton()).disabled(loading).padding(.top, 8)
    }

    // MARK: Pieces

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(38, weight: 700, width: 75).foregroundStyle(Color.ink)
            .multilineTextAlignment(.center).accessibilityAddTraits(.isHeader).padding(.bottom, 24)
    }

    @ViewBuilder private var errorMessage: some View {
        if !message.isEmpty {
            Text(message).archivo(14).foregroundStyle(Color.wrong).multilineTextAlignment(.center)
                .padding(.bottom, deactivated || waiting != nil ? 0 : 16).id("message")
        }
    }

    // A box with its label over it, and what's wrong with it under it. settled: a box checked as they type,
    // with a mark. Not a password or a code: only the API knows if that's right
    private func field(
        _ label: LocalizedStringKey, _ box: Box, error: String?, settled: Bool? = nil, @ViewBuilder input: () -> some View
    ) -> some View {
        let wrong = (tried || settled == true) && error != nil
        let focused = focus == box
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(label).archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
                if settled != nil {
                    Spacer(minLength: 0)
                    FieldMark(error: error != nil, shown: wrong)
                }
            }
            input().archivo(box == .code ? 20 : 16).foregroundStyle(Color.ink)
                .padding(.horizontal, 16).frame(minHeight: 48)
                .box(wrong: wrong, focused: focused)
            if wrong, let error { Text(error).archivo(13).foregroundStyle(Color.wrong).padding(.horizontal, 4) }
        }
        .padding(.bottom, 16)
    }

    // MARK: Sending

    private func logIn() {
        tried = true
        if LoginRules.emailError(email) != nil { return focus = .email }
        if LoginRules.passwordError(password) != nil { return focus = passwordBox }
        focus = nil // puts the keyboard away, which would cover the answer
        send {
            let captcha = try check.take()
            challenge = try await session.logIn(email: email, password: password, remember: remember, captcha: captcha)
            tried = challenge == nil
        }
    }

    private func signIn(with provider: Provider) {
        focus = nil
        tried = false
        send {
            guard let proof = try await SocialSignIn(appleSheet: appleSheet, browser: browser).proof(from: provider) else { return }
            try await logIn(with: proof)
        }
    }

    // From the password box, or the button that adds Apple or Google to the account it's for
    private func sendPassword() {
        guard let waiting, !deactivated else { return logIn() }
        guard !password.isEmpty else { return }
        focus = nil
        send { try await logIn(with: waiting, password: password) }
    }

    private func logIn(with proof: SocialProof, reactivate: Bool = false, password: String? = nil) async throws {
        do {
            challenge = try await session.logIn(with: proof, remember: remember, reactivate: reactivate, password: password)
        } catch let error as ApiError {
            // 403: deactivated. 409: the email has an account, whose password is needed. 401: not that one
            if error.status == 403 || error.status == 409 || (password != nil && error.status == 401) { waiting = proof }
            throw error
        }
    }

    // With the details just typed, which then log them in
    private func reactivate() {
        guard !loading else { return }
        focus = nil
        (loading, reactivating, message) = (true, true, "")
        Task {
            defer { (loading, reactivating) = (false, false) }
            do {
                try await session.reactivate(email: email, password: password, captcha: check.next())
                deactivated = false
            } catch { return message = error.localizedDescription }
            do {
                challenge = try await session.logIn(email: email, password: password, remember: remember, captcha: check.next())
            } catch { session.notice = String(localized: "Account reactivated. Log in to continue.") }
        }
    }

    private func enterCode() {
        tried = true
        guard let challenge, LoginRules.codeError(code, recovery: usingRecovery) == nil else { return focus = .code }
        send {
            do {
                try await session.enterCode(code, challenge: challenge, remember: remember)
            } catch let error as ApiError where error.status == 401 {
                // The 5 minutes to enter it ran out, so start over from the password
                backToPassword(message: error.message)
            }
        }
    }

    private func backToPassword(message: String) {
        challenge = nil
        code = ""
        usingRecovery = false
        tried = false
        self.message = message
    }

    private func send(_ work: @escaping () async throws -> Void) {
        guard !loading else { return }
        loading = true
        message = ""
        deactivated = false
        waiting = nil
        Task {
            defer { loading = false }
            do { try await work() } catch {
                deactivated = (error as? ApiError)?.status == 403 // only ever a deactivated account
                message = error.localizedDescription
            }
        }
    }
}

// What each box must hold: the website's rules (EmailField.jsx, TotpField.jsx)
enum LoginRules {
    static func emailError(_ email: String) -> String? {
        if email.isEmpty { return String(localized: "Enter your email address.") }
        let looksRight = email.wholeMatch(of: /[^@\s]+@[^@\s.][^@\s]*\.[^@\s]*[^@\s.]/) != nil
        return looksRight ? nil : String(localized: "Enter an email address like name@example.com.")
    }

    static func passwordError(_ password: String) -> String? {
        password.isEmpty ? String(localized: "Enter your password.") : nil
    }

    static func codeError(_ code: String, recovery: Bool) -> String? {
        if code.count == (recovery ? 11 : 6) { return nil }
        return recovery ? String(localized: "Enter the 11-character recovery code, like K7MQX-3RHPA.") : String(localized: "Enter the 6-digit code.")
    }

    // Drops anything a code can't hold, such as the space in a pasted "123 456"
    static func cleanCode(_ code: String, recovery: Bool) -> String {
        let allowed = recovery ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-" : "0123456789"
        return String(code.uppercased().filter(allowed.contains).prefix(recovery ? 11 : 6))
    }
}
