import AuthenticationServices
import SwiftUI
import UniformTypeIdentifiers

extension Account {
    // Without a password, they confirm it's them with the sign-in they have: one this phone offers, if it can
    var confirmWith: Provider? {
        let linked = (logins ?? []).compactMap(Provider.init)
        return linked.first(where: Provider.ready.contains) ?? linked.first
    }
}

// The password rule, as the website's (NewPasswordField.jsx). The API also refuses ones that are easy to guess
enum NewPassword {
    static func isLong(_ text: String) -> Bool { text.unicodeScalars.count >= 10 }
    static func hasSymbol(_ text: String) -> Bool { text.unicodeScalars.contains { !("a"..."z").contains($0) && !("A"..."Z").contains($0) && !("0"..."9").contains($0) } }

    static func error(_ text: String) -> String? {
        if text.isEmpty { return String(localized: "Enter a password.") }
        if text.unicodeScalars.count > 128 { return String(localized: "Use 128 characters or fewer.") }
        if !isLong(text) { return String(localized: "Use at least 10 characters.") }
        return hasSymbol(text) ? nil : String(localized: "Add a symbol like ! @ # $.")
    }
}

// A password, which the eye shows. `isNew`: the rule under it, each half with a mark of its own
struct PasswordBox: View {
    let label: LocalizedStringKey
    @Binding var text: String
    var isNew = false
    let tried: Bool
    @State private var shows = false
    @State private var settled = false
    @FocusState private var focus: Int?

    var body: some View {
        let error = isNew ? NewPassword.error(text) : LoginRules.passwordError(text), wrong = (tried || isNew && settled) ? error : nil
        VStack(alignment: .leading, spacing: 8) {
            Text(label).archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
            HStack(spacing: 0) {
                // Both stay, as on the log in screen: iPhone takes the hidden one going away for a log in
                ZStack {
                    input(SecureField("", text: $text), 0, seen: !shows)
                    input(TextField("", text: $text), 1, seen: shows)
                }
                Button {
                    shows.toggle()
                    if focus != nil { focus = shows ? 1 : 0 }
                } label: {
                    Image(systemName: shows ? "eye.slash" : "eye").font(.system(size: 17)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel(shows ? "Hide password" : "Show password")
            }
            .padding(.leading, 12).frame(minHeight: 48).box(wrong: wrong != nil, focused: focus != nil)
            .settling($settled, text: text, focused: focus != nil, error: isNew ? error : nil)
            if isNew {
                rule(NewPassword.isLong(text), wrong != nil, "10 characters or more", count: text.unicodeScalars.count)
                rule(NewPassword.hasSymbol(text), wrong != nil, "A symbol, like ! @ # $")
                if let wrong, NewPassword.isLong(text), NewPassword.hasSymbol(text) { Text(verbatim: wrong).archivo(13).foregroundStyle(Color.wrong) } // too long
            } else if let wrong {
                Text(verbatim: wrong).archivo(13).foregroundStyle(Color.wrong)
            }
        }
    }

    private func input(_ field: some View, _ box: Int, seen: Bool) -> some View {
        field.textContentType(isNew ? .newPassword : .password).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done)
            .archivo(16).foregroundStyle(Color.ink).focused($focus, equals: box).frame(minHeight: 48)
            .accessibilityLabel(label).opacity(seen ? 1 : 0).allowsHitTesting(seen).accessibilityHidden(!seen)
    }

    private func rule(_ met: Bool, _ shown: Bool, _ text: LocalizedStringKey, count: Int? = nil) -> some View {
        HStack(spacing: 10) {
            FieldMark(error: !met, shown: shown)
            Text(text).archivo(14).foregroundStyle(Color.quiet)
            Spacer(minLength: 0)
            if let count, !met { Text("\(count) of 10").archivo(14).monospacedDigit().foregroundStyle(Color.quiet) }
        }
        .accessibilityElement(children: .combine).accessibilityValue(met ? "Done" : "Not yet")
    }
}

// Every form here: its boxes, then Cancel and the button that sends it. `ready`: nothing is left to fix. `send` gets a
// way to confirm it's them, and closing Apple's or Google's sheet stops it without a word
private struct AccountForm<Boxes: View>: View {
    let title: String
    var about: LocalizedStringKey?
    let go, going: LocalizedStringKey
    var red = false
    let ready: Bool
    @Binding var tried: Bool
    let send: (_ confirm: @escaping (_ password: String) async throws -> Confirmation) async throws -> Void
    @ViewBuilder let boxes: Boxes
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.authorizationController) private var appleSheet
    @Environment(\.webAuthenticationSession) private var browser
    @State private var sending = false
    @State private var message = ""

    var body: some View {
        TallSheet(fits: true) {
            SheetTitle(text: title, about: about)
            boxes
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
        } foot: {
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true)).disabled(sending)
                Button(sending ? going : go, action: submit).buttonStyle(MainButton(red: red)).disabled(sending)
            }
        }
        .interactiveDismissDisabled(sending)
    }

    private func submit() {
        tried = true
        guard ready else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        (sending, message) = (true, "")
        Task {
            defer { sending = false }
            do { try await send(confirm) } catch is CancellationError {} catch {
                message = error.localizedDescription
                AccessibilityNotification.Announcement(message).post()
            }
        }
    }

    private func confirm(_ password: String) async throws -> Confirmation {
        guard session.account?.hasPassword == false else { return Confirmation(password: password) }
        guard let provider = session.account?.confirmWith, Provider.ready.contains(provider) else {
            throw ApiError(message: String(localized: "This app can't check it's you. Log in on repnetic.app to do this."))
        }
        guard let proof = try await SocialSignIn(appleSheet: appleSheet, browser: browser).proof(from: provider) else { throw CancellationError() }
        return Confirmation(provider: proof.provider, idToken: proof.idToken)
    }
}

private extension Session {
    // " Google asks you to confirm it's you." for a member with no password
    var asks: String { account?.hasPassword == false ? String(localized: " \(account?.confirmWith?.name ?? "") asks you to confirm it's you.") : "" }
    var needsPassword: Bool { account?.hasPassword != false }
}

struct NameForm: View {
    let onSaved: () -> Void
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var first: String
    @State private var last: String
    @State private var tried = false

    init(account: Account, onSaved: @escaping () -> Void) {
        self.onSaved = onSaved
        (_first, _last) = (State(initialValue: account.firstName ?? ""), State(initialValue: account.lastName ?? ""))
    }

    var body: some View {
        let names = [first, last].map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        AccountForm(title: String(localized: "Your name"), go: "Save", going: "Saving…", ready: !names.contains(""), tried: $tried) { _ in
            try await session.saveName(first: names[0], last: names[1])
            onSaved()
            dismiss()
        } boxes: {
            FormBox(label: String(localized: "First name"), value: first, check: Check(error: names[0].isEmpty ? String(localized: "Enter your first name.") : nil), tried: tried) { first = $0 }.textContentType(.givenName)
            FormBox(label: String(localized: "Last name"), value: last, check: Check(error: names[1].isEmpty ? String(localized: "Enter your last name.") : nil), tried: tried) { last = $0 }.textContentType(.familyName)
        }
    }
}

// It only emails a link to the new address: nothing changes until that's opened
struct EmailForm: View {
    let onSent: (String) -> Void
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var password = ""
    @State private var tried = false

    var body: some View {
        let to = email.trimmingCharacters(in: .whitespacesAndNewlines), error = LoginRules.emailError(to)
        AccountForm(
            title: String(localized: "Change email"), about: "We'll email a link to it. Nothing changes until you open it.\(session.asks)", go: "Send link", going: "Sending…",
            ready: error == nil && (!session.needsPassword || !password.isEmpty), tried: $tried) { confirm in
                let proof = with(try await confirm(password)) { $0.email = to }
                try await session.send("POST", "/account/email", proof)
                onSent(to)
                dismiss()
            } boxes: {
                FormBox(label: String(localized: "New email address"), value: email, kind: .email, prompt: "name@example.com", check: Check(error: error), tried: tried) { email = $0 }
                if session.needsPassword { PasswordBox(label: "Password", text: $password, tried: tried) }
            }
    }
}

struct PasswordForm: View {
    let onSaved: () -> Void
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var current = ""
    @State private var new = ""
    @State private var tried = false

    var body: some View {
        AccountForm(
            title: String(localized: "Change password"), go: "Change password", going: "Saving…", ready: !current.isEmpty && NewPassword.error(new) == nil, tried: $tried) { _ in
                try await session.changePassword(current, to: new)
                onSaved()
                dismiss()
            } boxes: {
                PasswordBox(label: "Current password", text: $current, tried: tried)
                PasswordBox(label: "New password", text: $new, isNew: true, tried: tried)
            }
    }
}

// Their password, then the key to add to the app and the code it shows, then the recovery codes to keep
struct TwoFactorForm: View {
    let email: String
    @Environment(Session.self) private var session
    @Environment(\.openURL) private var openURL
    @State private var password = ""
    @State private var key: String?
    @State private var code = ""
    @State private var codes: [String]?
    @State private var tried = false
    @State private var copied = false
    @State private var noApp = false

    var body: some View {
        if let codes {
            TallSheet(fits: true) {
                SheetTitle(text: String(localized: "Save your recovery codes"), about: "Each one gets you in once if you lose your phone.")
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), alignment: .leading)], alignment: .leading, spacing: 14) {
                    ForEach(codes, id: \.self) { Text(verbatim: $0).font(.system(.callout, design: .monospaced).weight(.medium)).foregroundStyle(Color.ink).textSelection(.enabled) }
                }
                .padding(16).group()
            } foot: {
                HStack(spacing: 8) {
                    Button("Save or send") {
                        let file = URL.temporaryDirectory.appending(path: "repnetic-recovery-codes.txt")
                        if (try? Data(codes.joined(separator: "\n").utf8).write(to: file)) != nil { share(file) }
                    }
                    .buttonStyle(MainButton(outline: true))
                    Button("I've saved them") {
                        try? FileManager.default.removeItem(at: .temporaryDirectory.appending(path: "repnetic-recovery-codes.txt"))
                        session.end(String(localized: "Two-factor is on. Log in again with your code."))
                    }
                    .buttonStyle(MainButton())
                }
            }
            .interactiveDismissDisabled() // a slip would lose them
        } else if let key {
            let error = LoginRules.codeError(code, recovery: false)
            AccountForm(
                title: String(localized: "Add it to your authenticator"), about: "Add Repnetic to the app, then enter the 6-digit code it shows.", go: "Turn on two-factor", going: "Checking…", ready: error == nil, tried: $tried) { _ in
                    codes = try await session.confirmTwoFactor(code: code)
                } boxes: {
                    VStack(alignment: .leading, spacing: 12) {
                        Button("Open authenticator app") { open(key) }.buttonStyle(MainButton(outline: true))
                        if noApp { Text("No authenticator app opened. Type this key into yours instead.").archivo(13).foregroundStyle(Color.wrong) }
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("Or type in this key").archivo(13).foregroundStyle(Color.quiet)
                                Text(verbatim: stride(from: 0, to: key.count, by: 4).map { String(key.dropFirst($0).prefix(4)) }.joined(separator: " "))
                                    .font(.system(.subheadline, design: .monospaced).weight(.medium)).foregroundStyle(Color.ink)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            Button(copied ? "Copied" : "Copy key") {
                                // Only on this phone, and gone in two minutes
                                UIPasteboard.general.setItems([[UTType.utf8PlainText.identifier: key]], options: [.localOnly: true, .expirationDate: Date(timeIntervalSinceNow: 120)])
                                copied = true
                            }
                            .buttonStyle(PillButton()).fixedSize()
                        }
                    }
                    .padding(16).group()
                    FormBox(label: String(localized: "6-digit code"), value: code, kind: .digits(6), prompt: "123456", check: Check(error: error), tried: tried) { code = $0 }.textContentType(.oneTimeCode)
                }
        } else {
            AccountForm(
                title: String(localized: "Turn on two-factor"), about: "A code from an authenticator app each time you log in. Enter your password to start.", go: "Continue", going: "Starting…", ready: !password.isEmpty, tried: $tried) { _ in
                    key = try await session.startTwoFactor(password: password)
                    tried = false
                } boxes: {
                    PasswordBox(label: "Password", text: $password, tried: tried)
                }
        }
    }

    private func open(_ key: String) {
        var link = URLComponents()
        (link.scheme, link.host, link.path) = ("otpauth", "totp", "/Repnetic:\(email.replacingOccurrences(of: ":", with: ""))")
        link.queryItems = [.init(name: "secret", value: key), .init(name: "issuer", value: "Repnetic")]
        guard let url = link.url else { return noApp = true }
        openURL(url) { opened in noApp = !opened }
    }
}

struct TwoFactorOffForm: View {
    @Environment(Session.self) private var session
    @State private var password = ""
    @State private var code = ""
    @State private var usingRecovery = false
    @State private var tried = false

    var body: some View {
        let error = LoginRules.codeError(code, recovery: usingRecovery)
        AccountForm(
            title: String(localized: "Turn off two-factor"), about: "You're logged out everywhere, then log in with just your password.", go: "Turn off two-factor", going: "Checking…", red: true,
            ready: !password.isEmpty && error == nil, tried: $tried) { _ in
                try await session.turnOffTwoFactor(password: password, code: code)
            } boxes: {
                PasswordBox(label: "Password", text: $password, tried: tried)
                VStack(alignment: .leading, spacing: 0) {
                    FormBox(
                        label: usingRecovery ? String(localized: "Recovery code") : String(localized: "6-digit code from your authenticator app"), value: code, kind: usingRecovery ? .recovery : .digits(6),
                        check: Check(error: error), tried: tried) { code = $0 }.textContentType(usingRecovery ? nil : .oneTimeCode)
                        .id(usingRecovery) // a new box, or the number pad would stay up for a code with letters
                    Button(usingRecovery ? "Use a code from your app" : "Use a recovery code") { (usingRecovery, code, tried) = (!usingRecovery, "", false) }
                        .buttonStyle(TextButton(quiet: true)).padding(.bottom, -8)
                }
            }
    }
}

// Deactivates it, or deletes it and everything in it
struct CloseForm: View {
    let forGood: Bool
    @Environment(Session.self) private var session
    @State private var password = ""
    @State private var tried = false

    var body: some View {
        AccountForm(
            title: forGood ? String(localized: "Delete account") : String(localized: "Deactivate account"),
            about: forGood ? "This deletes your account, workouts, food log and weigh-ins for good. It can't be undone, so export your data first if you want a copy.\(session.asks)"
                : "You can reactivate it from the log in screen.\(session.asks)",
            go: forGood ? "Delete account forever" : "Deactivate account", going: forGood ? "Deleting…" : "Deactivating…", red: true, ready: !session.needsPassword || !password.isEmpty, tried: $tried) { confirm in
                try await session.close(confirm(password), forGood: forGood)
            } boxes: {
                if session.needsPassword { PasswordBox(label: "Password", text: $password, tried: tried) }
            }
    }
}
