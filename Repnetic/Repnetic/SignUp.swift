import AuthenticationServices
import SwiftUI

// What's typed to make an account
struct NewMember: Equatable {
    var first = "", last = "", password = ""
    var born = BirthDateField.Typed()
    var marketing = false // never ticked for them: a yes has to be theirs
}

// Nobody is logged in yet: the page that's open, and what one page hands to the next
@Observable
final class Door {
    enum Page { case welcome, logIn, create, inbox }

    // Someone who has had an account on this phone needn't be told what the app is
    private static let known = "has-account"
    static func isKnown() { UserDefaults.standard.set(true, forKey: known) }

    private(set) var page = UserDefaults.standard.bool(forKey: known) ? Page.logIn : .welcome
    var email = ""
    var challenge: String? // two-factor is on: Log in asks for a code
    var typed = NewMember() // only ever in memory: it holds their password

    func callAsFunction(_ page: Page) { self.page = page }
}

struct FrontDoor: View {
    @Environment(Session.self) private var session
    @State private var door = Door()

    var body: some View {
        Group {
            switch door.page {
            case .welcome: Welcome()
            case .logIn: LoginScreen()
            case .create: CreateAccount()
            case .inbox: CheckEmail()
            }
        }
        .environment(door)
        .onChange(of: door.page) { if door.page != .logIn { session.notice = "" } }
    }
}

// MARK: The first time the app opens

private struct Welcome: View {
    @Environment(Door.self) private var go
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var card: Int? = 0

    var body: some View {
        GeometryReader { screen in
            ScrollView {
                VStack(spacing: 0) {
                    Brand().padding(.vertical, 16)
                    ScrollView(.horizontal) {
                        HStack(spacing: 16) {
                            upNext.id(0)
                            calories.id(1)
                            more.id(2)
                        }
                        .scrollTargetLayout().fixedSize(horizontal: false, vertical: true)
                    }
                    .scrollTargetBehavior(.viewAligned).scrollPosition(id: $card, anchor: .center)
                    .safeAreaPadding(.horizontal, max(16, (screen.size.width - 280) / 2))
                    .scrollIndicators(.hidden).scrollClipDisabled()
                    dots
                    Spacer(minLength: 8)
                    Text("Log your lifts and your food in one app.").archivo(34, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text("Free to start, and it keeps working when the gym has no signal.").archivo(15).foregroundStyle(Color.quiet).padding(.top, 10).padding(.horizontal, 12)
                    Spacer(minLength: 20)
                }
                .multilineTextAlignment(.center).frame(maxWidth: .infinity, minHeight: screen.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 10) {
                Button("Create a free account") { go(.create) }.buttonStyle(MainButton())
                Button("Log in") { go(.logIn) }.buttonStyle(MainButton(outline: true))
            }
            .frame(maxWidth: 432).padding(.horizontal, 16).padding(.vertical, 8).frame(maxWidth: .infinity).background(Color.page)
        }
        .background(Color.page)
    }

    private var dots: some View {
        HStack(spacing: 0) {
            ForEach(0..<3) { i in
                Button { withAnimation(still ? nil : .snappy) { card = i } } label: {
                    Capsule().fill(i == card ? Color.ink : Color.fieldEdge).frame(width: i == card ? 22 : 8, height: 8)
                        .padding(.horizontal, 10).frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.plain).accessibilityLabel("Card \(i + 1) of 3").accessibilityAddTraits(i == card ? .isSelected : [])
            }
        }
        .animation(still ? nil : .snappy, value: card).padding(.top, 6)
    }

    private func panel(_ content: some View) -> some View {
        content.multilineTextAlignment(.leading).padding(20).frame(width: 280, alignment: .topLeading).frame(minHeight: 292, maxHeight: .infinity, alignment: .topLeading).hero()
    }

    private func title(_ text: LocalizedStringKey, _ size: CGFloat = 22) -> some View {
        Text(text).archivo(size, weight: 700, width: 75).foregroundStyle(Color.ink)
    }

    private var upNext: some View {
        panel(VStack(alignment: .leading, spacing: 0) {
            Text("Up next").archivo(14).foregroundStyle(Color.quiet)
            title("Push day", 28)
            Spacer(minLength: 8)
            Barbell(side: [20, 10], unit: .kg).padding(.horizontal, -20)
            Spacer(minLength: 8)
            Text("Bench press, 80 kg").archivo(16, weight: 600).foregroundStyle(Color.ink)
        })
        .accessibilityElement(children: .combine)
    }

    private var calories: some View {
        let macros: [Macro] = [.init("Protein", 121, 180, .plateBlue), .init("Carbs", 148, 250, .plateYellow), .init("Fat", 40, 70, .plateGreen)]
        return panel(VStack(alignment: .leading, spacing: 14) {
            title("Calories")
            HStack(spacing: 16) {
                MacroRings(macros: macros).scaleEffect(110 / 124).frame(width: 110, height: 110)
                VStack(alignment: .leading, spacing: 4) {
                    Text(verbatim: "914").archivo(34, weight: 700, width: 75).foregroundStyle(Color.ink)
                    Text("kcal left").archivo(14).foregroundStyle(Color.quiet)
                }
            }
            VStack(spacing: 6) { ForEach(macros.indices, id: \.self) { MacroLine(macro: macros[$0]) } }
        })
        .accessibilityElement(children: .combine)
    }

    private var more: some View {
        panel(VStack(alignment: .leading, spacing: 20) {
            title("Also in Repnetic")
            line("dumbbell", "Every set, every PR")
            line("square.grid.2x2", "Ready-made plans")
            line("calendar", "Bring your history")
            line("timer", "Works with no signal")
        })
    }

    private func line(_ icon: String, _ text: LocalizedStringKey) -> some View {
        HStack(spacing: 14) {
            Image(systemName: icon).font(.system(size: 17)).foregroundStyle(Color.quiet).frame(width: 24).accessibilityHidden(true)
            Text(text).archivo(15).foregroundStyle(Color.ink)
        }
    }
}

// MARK: Making an account

// A card in the middle of the page, as Log in's
private struct FormCard<Content: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                PlateDots().padding(.bottom, 16)
                Text(title).archivo(38, weight: 700, width: 75).foregroundStyle(Color.ink).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader).padding(.bottom, 24)
                content
            }
            .padding(.vertical, 40).padding(.horizontal, 28).panel()
            .frame(maxWidth: 432).padding(16).frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
        .defaultScrollAnchor(.center, for: .alignment)
        .background(Color.page)
    }
}

private struct CreateAccount: View {
    private enum Part { case names, born, email, password, end }

    @Environment(Session.self) private var session
    @Environment(Door.self) private var door
    @Environment(\.authorizationController) private var appleSheet
    @Environment(\.webAuthenticationSession) private var browser
    @State private var tried = false
    @State private var loading = false
    @State private var message = ""
    @State private var check = RobotCheck()

    var body: some View {
        @Bindable var door = door
        let typed = door.typed, first = clean(typed.first), last = clean(typed.last), email = clean(door.email)
        ScrollViewReader { scroll in
            FormCard(title: "Create account") {
                VStack(alignment: .leading, spacing: 16) {
                    SocialButtons(first: true, pick: signIn).disabled(loading)
                    HStack(alignment: .fieldBox, spacing: 12) {
                        FormBox(label: String(localized: "First name"), value: typed.first, check: Check(error: first.isEmpty ? String(localized: "Enter your first name.") : nil), tried: tried) { door.typed.first = $0 }.textContentType(.givenName)
                        FormBox(label: String(localized: "Last name"), value: typed.last, check: Check(error: last.isEmpty ? String(localized: "Enter your last name.") : nil), tried: tried) { door.typed.last = $0 }.textContentType(.familyName)
                    }
                    .id(Part.names)
                    BirthDateField(typed: $door.typed.born, tried: tried, jumps: !first.isEmpty && !last.isEmpty, hint: "To check you're 16 or over, and to work out your calorie target.").id(Part.born)
                    FormBox(label: String(localized: "Email address"), value: door.email, kind: .email, prompt: "name@example.com", check: Check(error: LoginRules.emailError(email)), tried: tried) { door.email = $0 }
                        .textContentType(.username).id(Part.email)
                    PasswordBox(label: "Password", text: $door.typed.password, isNew: true, tried: tried).id(Part.password)
                    Toggle("Email me new features, tips and offers (optional)", isOn: $door.typed.marketing)
                        .archivo(15, weight: 500).foregroundStyle(Color.quiet).tint(Color.plateRed)
                }
                .padding(.bottom, 24)
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong).multilineTextAlignment(.center).padding(.bottom, 16) }
                Button(loading ? "Creating account…" : "Create account") { create(scroll) }.buttonStyle(MainButton()).disabled(loading).id(Part.end)
                LegalLine(text: "By creating an account, you agree to our [Terms](https://repnetic.app/terms) and [Privacy policy](https://repnetic.app/privacy).").padding(.top, 16)
                Button("Back to log in") { door(.logIn) }.buttonStyle(TextButton()).disabled(loading).padding(.top, 8)
                RobotCheckBox(check: check).padding(.top, check.asking ? 16 : 0)
            }
            .onChange(of: message) {
                guard !message.isEmpty else { return }
                AccessibilityNotification.Announcement(message).post()
                withAnimation(.move) { scroll.scrollTo(Part.end) }
            }
        }
    }

    private func clean(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func create(_ scroll: ScrollViewProxy) {
        let typed = door.typed, first = clean(typed.first), last = clean(typed.last), email = clean(door.email)
        (tried, message) = (true, "")
        let wrong: Part? = first.isEmpty || last.isEmpty ? .names : typed.born.error != nil ? .born : LoginRules.emailError(email) != nil ? .email
            : NewPassword.error(typed.password) != nil ? .password : nil
        guard wrong == nil, let born = typed.born.date else { return withAnimation(.move) { scroll.scrollTo(wrong, anchor: .top) } }
        send {
            try await session.signUp(first: first, last: last, email: email, password: typed.password, born: born, marketing: typed.marketing, captcha: check.next())
            // The same answer for an email that already has an account, so this doesn't claim a new one
            door.email = email
            Door.isKnown()
            door(.inbox)
        }
    }

    // Someone who already has an account may need its password or to reactivate it: Log in asks for those
    private func signIn(with provider: Provider) {
        send {
            guard let proof = try await SocialSignIn(appleSheet: appleSheet, browser: browser).proof(from: provider) else { return }
            do {
                door.challenge = try await session.logIn(with: proof, remember: true) // as Log in starts
                if door.challenge != nil { door(.logIn) }
            } catch let error as ApiError where error.status == 403 || error.status == 409 {
                toLogIn(door, session, deactivated: error.status == 403)
            }
        }
    }

    private func send(_ work: @escaping () async throws -> Void) {
        guard !loading else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        (loading, message) = (true, "")
        Task {
            defer { loading = false }
            do { try await work() } catch { message = error.localizedDescription }
        }
    }
}

// The details are an account's already
private func toLogIn(_ door: Door, _ session: Session, deactivated: Bool) {
    door(.logIn)
    session.notice = deactivated ? String(localized: "Your account is deactivated. Log in here to reactivate it.")
        : String(localized: "You already have an account with a password. Log in with it here.")
}

// The link in their email opens the website, which confirms it. Back here, the details they typed log them in
private struct CheckEmail: View {
    @Environment(Session.self) private var session
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(Door.self) private var door
    @State private var check = RobotCheck()
    @State private var loading = false
    @State private var message = ""
    private let hasEmailApp = !EmailApp.here.isEmpty

    var body: some View {
        FormCard(title: "Check your email") {
            VStack(spacing: 16) {
                EmailIcon(size: 64)
                Text("We sent a link to \(strong(door.email, 16, typeSize))").archivo(16).foregroundStyle(Color.ink)
                Text("Open it to finish making your account, then come back here.").archivo(15).foregroundStyle(Color.quiet).padding(.top, -8).padding(.bottom, 8)
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                VStack(spacing: 8) {
                    EmailButton()
                    Button(loading ? "Checking…" : "I've opened it, log me in", action: logIn).buttonStyle(MainButton(outline: hasEmailApp)).disabled(loading)
                }
                Button("Wrong address? Change it") { door(.create) }.buttonStyle(TextButton()).disabled(loading)
                RobotCheckBox(check: check)
                VStack(spacing: 6) {
                    Text("Nothing after a few minutes?").archivo(15, weight: 600).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    Text("Look in your spam folder. Or tap “I've opened it, log me in”, and we'll send a new link.").archivo(14).foregroundStyle(Color.quiet)
                }
                .padding(.top, 20).frame(maxWidth: .infinity).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
            }
            .multilineTextAlignment(.center)
        }
        .onChange(of: message) { if !message.isEmpty { AccessibilityNotification.Announcement(message).post() } }
    }

    private func logIn() {
        (loading, message) = (true, "")
        Task {
            defer { loading = false }
            do {
                door.challenge = try await session.logIn(email: door.email, password: door.typed.password, remember: true, captcha: check.next())
                if door.challenge != nil { door(.logIn) }
            } catch let error as ApiError where error.status == 409 {
                message = String(localized: "That link hasn't been opened yet. We've sent you a new one.")
            } catch let error as ApiError where error.status == 401 || error.status == 403 {
                toLogIn(door, session, deactivated: error.status == 403) // the email had an account already
            } catch { message = error.localizedDescription }
        }
    }
}

// ** in a text makes the system's fonts bold, but not Archivo
private func strong(_ email: String, _ size: CGFloat, _ typeSize: DynamicTypeSize) -> Text {
    Text(verbatim: email).font(Archivo.font(size, 700, 100, typeSize)).foregroundStyle(Color.ink)
}

struct EmailIcon: View {
    let size: CGFloat
    var body: some View {
        Image(systemName: "envelope").font(.system(size: size * 0.42)).foregroundStyle(Color.ink).frame(width: size, height: size).background(Color.muted, in: .circle).accessibilityHidden(true)
    }
}

// iPhone can't say which email app is theirs, only which of the ones asked for are on it (Info.plist lists them too)
enum EmailApp: String, CaseIterable {
    case mail = "message", gmail = "googlegmail", outlook = "ms-outlook", yahoo = "ymail"

    var name: String {
        switch self {
        case .mail: "Mail"
        case .gmail: "Gmail"
        case .outlook: "Outlook"
        case .yahoo: "Yahoo Mail"
        }
    }
    var url: URL { URL(string: "\(rawValue)://")! }
    static var here: [EmailApp] { allCases.filter { UIApplication.shared.canOpenURL($0.url) } }
}

// Not there on a phone with none of them
struct EmailButton: View {
    @Environment(\.openURL) private var openURL
    @State private var picking = false
    private let apps = EmailApp.here

    var body: some View {
        if let first = apps.first {
            Button("Open email app") { if apps.count == 1 { openURL(first.url) } else { picking = true } }
                .buttonStyle(MainButton())
                .sheet(isPresented: $picking) {
                    MenuSheet(title: String(localized: "Open email app"), actions: apps.map { app in MenuAction(label: app.name) { openURL(app.url) } })
                }
        }
    }
}

// MARK: A forgotten password

struct ForgotSheet: View {
    @Binding var email: String
    let onSent: () -> Void
    @Environment(Session.self) private var session
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.dismiss) private var dismiss
    @State private var check = RobotCheck()
    @State private var tried = false
    @State private var sending = false
    @State private var sent = false
    @State private var message = ""

    private var to: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        TallSheet(fits: true) {
            if sent {
                EmailIcon(size: 56)
                // The API answers the same whether or not the email has an account
                SheetTitle(text: String(localized: "Check your email"), about: "If \(strong(to, 14, typeSize)) has an account, we've sent it a link. Choose your new password on the page it opens, then log in here.")
                Text("The link works for 15 minutes. If nothing comes, look in your spam folder.").archivo(14).foregroundStyle(Color.quiet)
            } else {
                SheetTitle(text: String(localized: "Forgot password"), about: "We'll email you a link to choose a new one.")
                FormBox(label: String(localized: "Email address"), value: email, kind: .email, prompt: "name@example.com", check: Check(error: LoginRules.emailError(to)), tried: tried) { email = $0 }
                    .textContentType(.username)
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                RobotCheckBox(check: check).padding(.top, check.asking ? 0 : -16)
            }
        } foot: {
            HStack(spacing: 8) {
                Button(sent ? "Done" : "Cancel") { dismiss() }.buttonStyle(MainButton(outline: true)).disabled(sending)
                if sent { EmailButton() } else {
                    Button(sending ? "Sending…" : "Send reset link", action: send).buttonStyle(MainButton()).disabled(sending)
                }
            }
        }
        .interactiveDismissDisabled(sending)
        .onChange(of: message) { if !message.isEmpty { AccessibilityNotification.Announcement(message).post() } }
    }

    private func send() {
        tried = true
        guard LoginRules.emailError(to) == nil else { return }
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        (sending, message) = (true, "")
        Task {
            defer { sending = false }
            do {
                try await session.forgotPassword(email: to, captcha: check.next())
                sent = true
                onSent()
            } catch { message = error.localizedDescription }
        }
    }
}
