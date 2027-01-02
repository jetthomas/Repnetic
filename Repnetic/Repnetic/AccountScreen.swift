import PhotosUI
import SwiftUI

// Who they are, Plus, the weigh-ins, and the settings, each group of them a page of its own
struct AccountScreen: View {
    private enum Open: Identifiable { case weight, tape, plus, leave, close(forGood: Bool); var id: String { "\(self)" } }

    let account: Account
    @Environment(Session.self) private var session
    @Environment(Workouts.self) private var workouts
    @Environment(Coaching.self) private var coaching
    @State private var open: Open?
    @State private var message = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Account").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                ProfileCard(account: account)
                // A PT's own one: a member who isn't a PT has a tab for theirs
                if account.isCoach == true, account.hasPt == true || account.pastPt == true {
                    let new = coaching.unread(asPt: false)
                    SettingsGroup { PageRow("Your PT", new > 0 ? "\(CountBadge.text(new)) new" : "Messages, and what they can see", to: .coach) }
                }
                plus
                SettingsGroup(title: "Progress and measurements") {
                    PageRow("Progress", "Your lifts, muscles trained and sets this week", to: .progress(from: .account))
                    OpenRow("Weight", "Today's weigh-in, and your trend") { open = .weight }
                    OpenRow("Body measurements", "Waist, chest, hips, arm and thigh") { open = .tape }
                }
                SettingsGroup(title: "Settings") {
                    PageRow("Workouts", "Unit, rest, RIR, my exercises, import", to: .settings(.workouts))
                    PageRow("Food and weight", "Weigh-ins, water goal, recipes", to: .settings(.food))
                    PageRow("App", "Reminders, rest alert, dark mode, language", to: .settings(.app))
                    PageRow("Name and sign-in", "Name, email, password, two-factor", to: .settings(.signIn))
                    PageRow("Your data", "Marketing emails, export, privacy policy, terms", to: .settings(.data))
                    PageRow("Help", "What's coming up, report a problem, send an idea", to: .settings(.help))
                }
                VStack(spacing: 8) {
                    if workouts.stillToSend > 0 {
                        Text(workouts.stillToSend == 1 ? "1 workout is still waiting to upload. Logging out keeps it on this phone until you log in here again."
                            : "\(workouts.stillToSend) workouts are still waiting to upload. Logging out keeps them on this phone until you log in here again.")
                            .archivo(14).foregroundStyle(Color.quiet).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if !message.isEmpty { Text(message).archivo(14).foregroundStyle(Color.wrong) }
                    LogOutButton(main: true) { message = $0 }
                    Button("Deactivate or delete account") { open = .leave }.buttonStyle(TextButton(quiet: true))
                }
                .frame(maxWidth: .infinity).padding(.top, 8)
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .sheet(item: $open) { sheet in
            switch sheet {
            case .weight: WeightSheet()
            case .tape: MeasurementsSheet()
            case .plus: PaidElsewhere()
            case .leave:
                MenuSheet(title: String(localized: "Deactivate or delete account"), actions: [
                    MenuAction(label: String(localized: "Deactivate")) { open = .close(forGood: false) },
                    MenuAction(label: String(localized: "Delete"), danger: true) { open = .close(forGood: true) },
                ]) {
                    Text("Deactivating can be undone. Deleting removes your account and all its data for good.").archivo(15).foregroundStyle(Color.quiet)
                }
            case .close(let forGood): CloseForm(forGood: forGood)
            }
        }
        // A reminder to weigh in was tapped
        .onChange(of: Alerts.shared.tapped, initial: true) {
            guard Alerts.shared.tapped == .weigh else { return }
            Alerts.shared.tapped = nil
            open = .weight
        }
    }

    // Plus is bought on the website, so nothing to buy or open here: only what it is, and how it's going
    private var plus: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: "Repnetic Plus").archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
            Text(plusLine).archivo(14).foregroundStyle(Color.quiet)
            if account.membershipStatus.map({ !["canceled", "incomplete_expired"].contains($0) }) == true, !session.isAdmin {
                Button("Manage membership") { open = .plus }.buttonStyle(MainButton(outline: true)).padding(.top, 12)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    private var plusLine: LocalizedStringKey {
        guard let until = account.membershipEndsAt.map(shortDay) ?? (account.plus ? nil : "") else { return session.isAdmin ? "Included free for admins." : "You have Plus." }
        if session.isAdmin { return "Included free for admins." }
        if account.membershipStatus == "past_due" { return "Your last payment failed. Update your card to keep Plus." }
        if account.membershipStatus == "trialing" { return "Free trial until \(until)" }
        if account.plus { return "Paid until \(until)" }
        return "Barcode scanner, recipes, exercise how-tos, progress charts, weekly sets against a target and a year of muscle history."
    }
}

private struct PaidElsewhere: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                SheetTitle(text: String(localized: "Your membership"))
                Text("You joined Plus on repnetic.app, and it works here too. To change your card or cancel, log in there and open Account, Manage membership.")
                    .archivo(15).foregroundStyle(Color.quiet)
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
    }
}

// MARK: The profile

private struct ProfileCard: View {
    let account: Account
    @Environment(Session.self) private var session
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var picked: PhotosPickerItem?
    @State private var picking = false
    @State private var saving = false
    @State private var saved = 0 // each one says so for 3 seconds
    @State private var saysSaved = false
    @State private var message = ""

    private var photo: UIImage? { account.avatar.flatMap { Data(base64Encoded: $0) }.flatMap(UIImage.init) }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(spacing: 16))) {
                HStack(spacing: 16) {
                    Group {
                        if let photo { Image(uiImage: photo).resizable().scaledToFill() } else {
                            Text(verbatim: initials).archivo(22, weight: 700).foregroundStyle(Color.ink).dynamicTypeSize(...DynamicTypeSize.xLarge)
                                .frame(width: 64, height: 64).background(Color.muted)
                        }
                    }
                    .frame(width: 64, height: 64).clipShape(.circle).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: account.name.isEmpty ? account.email : account.name).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink)
                        if !account.name.isEmpty { Text(verbatim: account.email).archivo(14).foregroundStyle(Color.quiet) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                Text(session.isAdmin ? "Admin" : account.plus ? "Plus" : "Free plan").archivo(13, weight: 600).foregroundStyle(Color.ink)
                    .padding(.horizontal, 12).padding(.vertical, 5).background(Color.muted, in: .capsule).fixedSize().frame(maxHeight: .infinity, alignment: .top)
            }
            .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 20) {
                Button(photo == nil ? "Add a photo" : "Change photo") { picking = true }
                if photo != nil { Button { save(nil) } label: { Text("Remove photo").foregroundStyle(Color.wrong) } }
            }
            .buttonStyle(SmallButton()).disabled(saving).padding(.top, 4).padding(.bottom, -10)
            if saysSaved { Text("Photo saved.").archivo(14).foregroundStyle(Color.right).padding(.top, 4) }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong).padding(.top, 4) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
        // Apple's own picker: the app sees only the photo picked, and needs no permission for the rest
        .photosPicker(isPresented: $picking, selection: $picked, matching: .images)
        .onChange(of: picked) {
            guard let picked else { return }
            self.picked = nil // so the same one can be picked again
            save(picked)
        }
        .task(id: saved) {
            guard saved > 0 else { return }
            saysSaved = true
            AccessibilityNotification.Announcement(String(localized: "Photo saved.")).post()
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { saysSaved = false }
        }
    }

    private var initials: String {
        let parts = [account.firstName, account.lastName].compactMap { $0?.first }
        return (parts.isEmpty ? String(account.email.prefix(1)) : String(parts)).uppercased()
    }

    private func save(_ item: PhotosPickerItem?) {
        (saving, message, saysSaved) = (true, "", false)
        Task {
            defer { saving = false }
            do {
                guard let item else { return try await session.savePhoto(nil) }
                guard let data = try? await item.loadTransferable(type: Data.self), let square = avatar(data) else {
                    throw ApiError(message: String(localized: "That file isn't a photo we can read. Try another one."))
                }
                try await session.savePhoto(square)
                saved += 1
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

// Any photo as a 256-pixel square JPEG, cut from its middle. Drawn again, so where and when it was taken don't go with it
func avatar(_ photo: Data) -> Data? {
    let small: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1024]
    guard let source = CGImageSourceCreateWithData(photo as CFData, nil), let image = CGImageSourceCreateThumbnailAtIndex(source, 0, small as CFDictionary) else { return nil }
    let scale = 256 / CGFloat(min(image.width, image.height)), size = CGSize(width: CGFloat(image.width) * scale, height: CGFloat(image.height) * scale)
    let format = UIGraphicsImageRendererFormat()
    (format.scale, format.opaque) = (1, true)
    return UIGraphicsImageRenderer(size: CGSize(width: 256, height: 256), format: format).jpegData(withCompressionQuality: 0.85) { _ in
        UIImage(cgImage: image).draw(in: CGRect(origin: CGPoint(x: (256 - size.width) / 2, y: (256 - size.height) / 2), size: size))
    }
}

struct SmallButton: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.archivo(14, weight: 600).foregroundStyle(Color.ink).frame(minHeight: 44).contentShape(.rect)
            .opacity(!isEnabled || configuration.isPressed ? 0.5 : 1)
    }
}

// MARK: What the settings are made of

// Rows in a card, with a line between them
struct SettingsGroup<Content: View>: View {
    var title: LocalizedStringKey?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let title { Text(title).archivo(14, weight: 600).foregroundStyle(Color.quiet).padding(.horizontal, 4).padding(.top, 8).accessibilityAddTraits(.isHeader) }
            VStack(spacing: 0) {
                Group(subviews: content) { rows in
                    ForEach(rows) { row in
                        if row.id != rows.first?.id { Color.cardEdge.frame(height: 1) }
                        row
                    }
                }
            }
            .buttonStyle(.plain).panel()
        }
    }
}

struct RowWords: View {
    let name: Text
    var about: Text?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            name.archivo(16).foregroundStyle(Color.ink)
            if let about { about.archivo(13).foregroundStyle(Color.quiet) }
        }
        .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
    }
}

private extension View {
    func row() -> some View { padding(.horizontal, 20).padding(.vertical, 10).frame(minHeight: 62).contentShape(.rect) }
}

// Opens a page
struct PageRow: View {
    let name, about: LocalizedStringKey, page: AppPage
    init(_ name: LocalizedStringKey, _ about: LocalizedStringKey, to page: AppPage) { (self.name, self.about, self.page) = (name, about, page) }

    var body: some View { NavigationLink(value: page) { RowWords(name: Text(name), about: Text(about)).row() } }
}

// Opens a sheet
struct OpenRow: View {
    let name, about: Text, action: () -> Void
    init(_ name: LocalizedStringKey, _ about: LocalizedStringKey, action: @escaping () -> Void) { (self.name, self.about, self.action) = (Text(name), Text(about), action) }
    init(verbatim name: String, _ about: String, action: @escaping () -> Void) { (self.name, self.about, self.action) = (Text(verbatim: name), Text(verbatim: about), action) }

    var body: some View { Button(action: action) { RowWords(name: name, about: about).row() } }
}

struct SwitchRow: View {
    let name: LocalizedStringKey, about: LocalizedStringKey
    @Binding var on: Bool
    init(_ name: LocalizedStringKey, _ about: LocalizedStringKey, on: Binding<Bool>) { (self.name, self.about, _on) = (name, about, on) }
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Toggle(isOn: $on) { RowWords(name: Text(name), about: Text(about)) }.tint(Color.plateRed).row().opacity(isEnabled ? 1 : 0.5)
    }
}

// Something that's picked, or changed by a button at its end. `said`: what just worked, under it
struct ControlRow<Control: View>: View {
    let name: LocalizedStringKey
    var about: Text?
    var said = ""
    @ViewBuilder let control: Control

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 16) {
                RowWords(name: Text(name), about: about)
                control
            }
            if !said.isEmpty { Text(verbatim: said).archivo(14).foregroundStyle(Color.ink).padding(.top, 8).padding(.bottom, 4) }
        }
        .row()
    }
}

// A page over Account, or over one of its pages
struct SubPage<Content: View>: View {
    let title: LocalizedStringKey
    var back: LocalizedStringKey = "Back to Account"
    @ViewBuilder let content: Content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 0) {
                    Button(back) { dismiss() }.buttonStyle(TextButton(quiet: true)).padding(.top, -12)
                    Text(title).archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                }
                content
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively).background(Color.page)
    }
}

// MARK: The settings

enum SettingsPage: Hashable {
    case workouts, food, app, signIn, data, help, exercises, importing

    @ViewBuilder var screen: some View {
        switch self {
        case .workouts: WorkoutSettings()
        case .food: FoodSettings()
        case .app: AppSettings()
        case .signIn: SignInSettings()
        case .data: DataSettings()
        case .help: HelpSettings()
        case .exercises: MyExercises()
        case .importing: ImportScreen()
        }
    }
}

private struct WorkoutSettings: View {
    @AppStorage("unit") private var unit = WeightUnit.kg
    @AppStorage("rest") private var rest = 90
    @AppStorage("show-rir") private var showsRir = false
    @AppStorage("show-workout") private var showsWorkout = true

    var body: some View {
        SubPage(title: "Workouts") {
            SettingsGroup {
                ControlRow(name: "Weight unit") {
                    Picker("Weight unit", selection: $unit) { ForEach(WeightUnit.allCases, id: \.self) { Text(verbatim: $0.rawValue).tag($0) } }.pickerStyle(.segmented).frame(width: 120)
                }
                ControlRow(name: "Default rest", about: Text("Each exercise can have its own in a workout")) {
                    PickButton(
                        label: String(localized: "Default rest"), options: Settings.restChoices.filter { $0 >= 60 || $0 == rest }.map { ($0, clock(TimeInterval($0))) }, picked: rest) { rest = $0 }
                }
                SwitchRow("Show RIR on sets", "How many more reps you could have done", on: $showsRir)
                PageRow("My exercises", "Ones the library is missing", to: .settings(.exercises))
                PageRow("Import workouts", "From a CSV export", to: .settings(.importing))
                SwitchRow("Workout tab", "Past workouts stay in History either way", on: $showsWorkout)
            }
        }
    }
}

private struct FoodSettings: View {
    @AppStorage("unit") private var unit = WeightUnit.kg
    @AppStorage("weigh-in-every") private var every = 1
    @AppStorage("water") private var water = Settings.usualWater
    @AppStorage("show-recipes") private var showsRecipes = false
    @AppStorage("show-calories") private var showsCalories = true

    var body: some View {
        SubPage(title: "Food and weight") {
            SettingsGroup {
                ControlRow(name: "Weigh in", about: Text("The Weight pop-up says when it's due")) {
                    PickButton(label: String(localized: "Weigh in"), options: (1...7).map { ($0, Settings.often($0)) }, picked: every) { every = $0 }
                }
                ControlRow(name: "Water goal", about: Text("The Water card on Calories")) {
                    PickButton(label: String(localized: "Water goal"), options: Settings.waterChoices.map { ($0, WaterUnit(unit).text($0)) }, picked: water) { water = $0 }
                }
                SwitchRow("Recipes", "On Calories and in Add food. Your recipes are kept either way", on: $showsRecipes)
                SwitchRow("Calories tab", "Your entries are kept either way", on: $showsCalories)
            }
        }
    }
}

private struct AppSettings: View {
    @AppStorage("remind-train") private var trains = false
    @AppStorage("remind-days") private var days = "135"
    @AppStorage("remind-train-at") private var trainAt = Settings.trainAt
    @AppStorage("remind-weigh") private var weighs = false
    @AppStorage("remind-weigh-at") private var weighAt = Settings.weighAt
    @AppStorage("rest-alert") private var tellsRest = false
    @AppStorage("theme") private var look = ""
    @Environment(\.colorScheme) private var scheme
    @Environment(\.openURL) private var openURL

    var body: some View {
        let blocked = Alerts.shared.isBlocked
        SubPage(title: "App") {
            if blocked {
                SettingsGroup {
                    ControlRow(name: "Notifications are off", about: Text("Reminders and the rest alert need them")) {
                        Button("Open Settings") { openURL(URL(string: UIApplication.openNotificationSettingsURLString)!) }.buttonStyle(PillButton())
                    }
                }
            }
            SettingsGroup(title: "Reminders") {
                alertRow("Remind me to train", "Not on days you've already trained", $trains)
                if trains, !blocked {
                    dayPicks
                    timeRow("Time to be reminded to train", $trainAt)
                }
                alertRow("Remind me to weigh in", "Every day, unless you already have", $weighs)
                if weighs, !blocked { timeRow("Time to be reminded to weigh in", $weighAt) }
            }
            SettingsGroup(title: "In a workout") { alertRow("Tell me when rest is over", "A sound and a notice, even with the phone locked", $tellsRest) }
            SettingsGroup(title: "Look") {
                SwitchRow("Dark mode", "Starts with your phone's setting", on: Binding { scheme == .dark } set: { look = $0 ? "dark" : "light" })
            }
            SettingsGroup {
                ControlRow(name: "Language", about: Words.language == "en" ? nil : Text("Computer translation, not checked yet")) {
                    // iPhone keeps an app's language on its own page in Settings, and opens the app again in the new one
                    Button(Words.languageName) { openURL(URL(string: UIApplication.openSettingsURLString)!) }.buttonStyle(PillButton())
                        .accessibilityLabel("Language").accessibilityValue(Words.languageName).accessibilityHint("Opens Settings")
                }
            }
        }
        .task { await Alerts.shared.check() }
    }

    // Turning one on is when iPhone asks
    private func alertRow(_ name: LocalizedStringKey, _ about: LocalizedStringKey, _ on: Binding<Bool>) -> some View {
        let blocked = Alerts.shared.isBlocked
        return SwitchRow(name, blocked ? "Blocked in your phone's Settings, under Notifications" : about, on: Binding { on.wrappedValue && !blocked } set: { yes in
            on.wrappedValue = yes
            guard yes else { return }
            Task { if await !Alerts.shared.allow() { on.wrappedValue = false } }
        })
        .disabled(blocked)
    }

    private var dayPicks: some View {
        HStack(spacing: 4) {
            ForEach(Week.days(), id: \.self) { date in
                let day = String((Calendar(identifier: .gregorian).component(.weekday, from: date) + 5) % 7 + 1), on = days.contains(day)
                Button {
                    days = String((on ? days.filter { String($0) != day } : days + day).sorted())
                    if days.isEmpty { (trains, days) = (false, "135") } // no days left is the same as off
                } label: {
                    Text(date, format: .dateTime.weekday(.abbreviated)).archivo(13, weight: 600).foregroundStyle(on ? Color.onInk : Color.ink).lineLimit(1).minimumScaleFactor(0.6)
                        .frame(maxWidth: .infinity, minHeight: 44).background(on ? Color.ink : Color.clear, in: .capsule).overlay { Capsule().strokeBorder(on ? Color.ink : Color.fieldEdge) }.contentShape(.capsule)
                }
                .accessibilityLabel(Text(date, format: .dateTime.weekday(.wide))).accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge).padding(.horizontal, 16).padding(.vertical, 12)
        .accessibilityElement(children: .contain).accessibilityLabel("Days to be reminded to train")
    }

    private func timeRow(_ spoken: LocalizedStringKey, _ minutes: Binding<Int>) -> some View {
        let calendar = Calendar.current, midnight = calendar.startOfDay(for: .now)
        return ControlRow(name: "Time") {
            DatePicker(spoken, selection: Binding {
                calendar.date(bySettingHour: minutes.wrappedValue / 60, minute: minutes.wrappedValue % 60, second: 0, of: midnight) ?? midnight
            } set: { date in
                let at = calendar.dateComponents([.hour, .minute], from: date)
                minutes.wrappedValue = (at.hour ?? 0) * 60 + (at.minute ?? 0)
            }, displayedComponents: .hourAndMinute).labelsHidden().tint(Color.plateRed)
        }
    }
}

private struct SignInSettings: View {
    private enum Open: Identifiable { case name, email, password, twoFactorOn, twoFactorOff; var id: Self { self } }

    @Environment(Session.self) private var session
    @State private var open: Open?
    @State private var said: (row: Open, text: String)?

    var body: some View {
        if let account = session.account {
            let hasPassword = account.hasPassword != false, provider = account.confirmWith?.name ?? ""
            SubPage(title: "Name and sign-in") {
                SettingsGroup {
                    ControlRow(name: "Name", about: account.name.isEmpty ? Text("Not added yet") : Text(verbatim: account.name), said: saying(.name)) {
                        button(account.name.isEmpty ? "Add" : "Change", .name).accessibilityLabel(account.name.isEmpty ? "Add name" : "Change name")
                    }
                    ControlRow(name: "Email", about: Text(verbatim: account.email), said: saying(.email)) { button("Change", .email).accessibilityLabel("Change email") }
                    if hasPassword {
                        ControlRow(name: "Password", said: saying(.password)) { button("Change", .password).accessibilityLabel("Change password") }
                    } else {
                        ControlRow(name: "Password", about: Text("You sign in with \(provider). To add a password, use Forgot password on the log in screen.")) {}
                    }
                    if hasPassword || session.twoFactor {
                        ControlRow(name: "Two-factor authentication", about: session.twoFactor ? Text("On. A code from an authenticator app each time you log in") : Text("Off. A code from an authenticator app each time you log in")) {
                            button(session.twoFactor ? "Turn off" : "Turn on", session.twoFactor ? .twoFactorOff : .twoFactorOn).accessibilityLabel(session.twoFactor ? "Turn off two-factor" : "Turn on two-factor")
                        }
                    } else {
                        ControlRow(name: "Two-factor authentication", about: Text("Add a password first: it turns on with your password")) {}
                    }
                }
            }
            .sheet(item: $open) { form in
                switch form {
                case .name: NameForm(account: account) { said = (.name, String(localized: "Name saved.")) }
                case .email: EmailForm { said = (.email, String(localized: "We've sent a link to \($0). Open it within an hour to finish the change.")) }
                case .password: PasswordForm { said = (.password, String(localized: "Password changed. Other devices have been logged out.")) }
                case .twoFactorOn: TwoFactorForm(email: account.email)
                case .twoFactorOff: TwoFactorOffForm()
                }
            }
        }
    }

    private func saying(_ row: Open) -> String { said?.row == row ? said?.text ?? "" : "" }

    private func button(_ text: LocalizedStringKey, _ form: Open) -> some View {
        Button(text) { (said, open) = (nil, form) }.buttonStyle(PillButton()).fixedSize()
    }
}

private struct DataSettings: View {
    @Environment(Session.self) private var session
    @Environment(Exporting.self) private var exporting
    @State private var open: PolicyPage?
    @State private var message = ""

    var body: some View {
        SubPage(title: "Your data") {
            SettingsGroup {
                if let marketing = session.account?.marketing {
                    SwitchRow("Marketing emails", "New features, tips and offers", on: Binding { marketing } set: { on in
                        message = ""
                        Task { do { try await session.saveMarketing(on) } catch { message = error.localizedDescription } }
                    })
                }
                ControlRow(name: "Export data", about: exporting.isWorking ? Text("You can leave this page. We'll tell you when it's ready.")
                    : Text("All your workouts, food, weigh-ins, water and measurements, as a spreadsheet")) {
                    Button(!exporting.isWorking ? "Export" : exporting.percent.map { "Exporting \($0)%" } ?? "Exporting…") { exporting.start(session) }
                        .buttonStyle(PillButton()).monospacedDigit().disabled(exporting.isWorking).fixedSize()
                }
                OpenRow("Privacy policy", "What Repnetic keeps and who sees it") { open = .privacy }
                OpenRow("Terms", "Plus, refunds, and training safely") { open = .terms }
            }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
        }
        .sheet(item: $open) { PolicySheet(page: $0) }
    }
}

private struct HelpSettings: View {
    private enum Kind { case problem, idea }

    @Environment(Session.self) private var session
    @State private var kind = Kind.problem
    @State private var text = ""
    @State private var tried = false
    @State private var sent = false
    @State private var sending = false
    @State private var message = ""
    @State private var showsComing = false
    @FocusState private var typing: Bool

    var body: some View {
        SubPage(title: "Help") {
            SettingsGroup { OpenRow("What's coming up", "What we're working on next") { showsComing = true } }
            VStack(alignment: .leading, spacing: 16) {
                if sent {
                    Text("Sent. We'll get back to you by email.").archivo(16, weight: 500).foregroundStyle(Color.ink)
                    Button("Send another") { sent = false }.buttonStyle(MainButton(outline: true))
                } else {
                    form
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
        }
        .sheet(isPresented: $showsComing) { ComingUp() }
    }

    @ViewBuilder private var form: some View {
        let problem = kind == .problem, label = problem ? String(localized: "What went wrong?") : String(localized: "What would you like to see?"), blank = text.allSatisfy(\.isWhitespace), wrong = tried && blank
        labelled("What's it about?") { Segmented(options: [(.problem, String(localized: "A problem")), (.idea, String(localized: "An idea"))], picked: kind) { (kind, tried) = ($0, false) } }
        VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: label).archivo(14, weight: 500).foregroundStyle(Color.quiet).accessibilityHidden(true)
            CleanField(
                value: text, prompt: Text(problem ? "What you were doing, and what happened" : "What it would do for you").foregroundStyle(Color.quiet), axis: .vertical,
                clean: { String($0.prefix(1900)) }) { text = $0 }
                .focused($typing).lineLimit(5...10).archivo(16).foregroundStyle(Color.ink).padding(12).contentShape(.rect).onTapGesture { typing = true }
                .box(wrong: wrong, focused: typing).accessibilityLabel(label)
            if wrong { Text(problem ? "Write what went wrong." : "Write your idea.").archivo(13).foregroundStyle(Color.wrong) }
        }
        Text("We'll reply to \(session.account?.email ?? "").").archivo(14).foregroundStyle(Color.quiet)
        if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
        Button(sending ? "Sending…" : "Send") { send(blank) }.buttonStyle(MainButton()).disabled(sending)
    }

    private func send(_ blank: Bool) {
        tried = true
        guard !blank else { return }
        (typing, sending, message) = (false, true, "")
        Task {
            defer { sending = false }
            do {
                // Support tells the two apart by how it starts
                try await session.send("POST", "/account/support", ["message": (kind == .idea ? "Idea: " : "") + text])
                (text, tried, sent) = ("", false, true)
            } catch {
                message = error.localizedDescription
            }
        }
    }
}

// The list the admins keep
private struct ComingUp: View {
    private struct Item: Decodable, Identifiable { var id: Int, title, body: String }

    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var items: [Item]?
    @State private var message = ""

    var body: some View {
        FittedSheet {
            VStack(alignment: .leading, spacing: 16) {
                SheetTitle(text: String(localized: "What's coming up"), about: "What we're working on next. Plans can change.")
                if let items {
                    if items.isEmpty { Text("Nothing announced yet.").archivo(15).foregroundStyle(Color.quiet) }
                    ForEach(items) { item in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(verbatim: item.title).archivo(16, weight: 600).foregroundStyle(Color.ink)
                            Text(verbatim: item.body).archivo(14).foregroundStyle(Color.quiet)
                        }
                    }
                } else if message.isEmpty {
                    Grey(height: 60, radius: 12).accessibilityLabel("Loading")
                } else {
                    Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong)
                }
                Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
            }
        }
        .task { do { items = try await session.get("/upcoming") } catch { if !Task.isCancelled { message = error.localizedDescription } } }
    }
}
