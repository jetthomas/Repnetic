import SwiftUI

// The privacy policy and the terms, copied from the website by gym-web/src/appPolicy.test.jsx
struct Policy: Decodable {
    struct Block: Decodable { var kind, text: String }

    var version: String
    var blocks: [Block]

    static let current = read("privacy")
    static let terms = read("terms")

    private static func read(_ name: String) -> Policy {
        try! JSONDecoder().decode(Policy.self, from: Data(contentsOf: Bundle.main.url(forResource: name, withExtension: "json")!))
    }

    // Dates as YYYY-MM-DD, so they compare as text. Not "different": a member who accepted a newer one on
    // the website mustn't be asked for this older one
    static func isDue(_ accepted: String?) -> Bool { (accepted ?? "") < current.version }
}

// Before the app opens: the policy, read to its end and accepted
struct PrivacyGate: View {
    let changed: Bool
    @Environment(Session.self) private var session
    @State private var readToEnd = false
    @State private var saving = false
    @State private var message = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(changed ? "Our privacy policy has changed" : "Our privacy policy")
                    .archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                Text("Read it to the end, then accept it to use Repnetic.")
                    .archivo(15).foregroundStyle(Color.quiet).padding(.top, 8).padding(.bottom, 24)
                PolicyText(policy: .current).padding(20).panel()
            }
            .padding(16).frame(maxWidth: 720).frame(maxWidth: .infinity)
        }
        .onScrollGeometryChange(for: Bool.self) { $0.visibleRect.maxY >= $0.contentSize.height - 40 } action: { _, end in
            if end { readToEnd = true }
        }
        .background(Color.page)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 4) {
                if !message.isEmpty { Text(message).archivo(14).foregroundStyle(Color.wrong).multilineTextAlignment(.center) }
                Button(saving ? "Saving…" : readToEnd ? "I accept" : "Scroll to the end to accept", action: accept)
                    .buttonStyle(MainButton()).disabled(!readToEnd || saving)
                LogOutButton { message = $0 }
            }
            .frame(maxWidth: 432).padding(.horizontal, 16).padding(.top, 12).frame(maxWidth: .infinity)
            .background(Color.page)
            .overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
        }
    }

    private func accept() {
        saving = true
        message = ""
        Task {
            defer { saving = false }
            do { try await session.acceptPrivacy(Policy.current.version) } catch { message = error.localizedDescription }
        }
    }
}

// The text of one of them
struct PolicyText: View {
    let policy: Policy

    // Not lazy: a screen reader has to be able to reach the end
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Last updated \(updated)").archivo(13).foregroundStyle(Color.quiet)
            ForEach(policy.blocks.indices, id: \.self) { i in block(policy.blocks[i]) }
        }
    }

    private var updated: String {
        guard let date = try? Date(policy.version, strategy: .iso8601.year().month().day()) else { return policy.version }
        var style = Date.FormatStyle(date: .long, time: .omitted)
        style.timeZone = .gmt
        return date.formatted(style)
    }

    @ViewBuilder private func block(_ block: Policy.Block) -> some View {
        let text = Text((try? AttributedString(markdown: block.text)) ?? AttributedString(block.text))
        switch block.kind {
        case "h2":
            text.archivo(20, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader).padding(.top, 12)
        case "li":
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Circle().fill(Color.quiet).frame(width: 5, height: 5).alignmentGuide(.firstTextBaseline) { $0[.bottom] + 3 }.accessibilityHidden(true)
                text.archivo(15).foregroundStyle(Color.ink).tint(Color.ink)
            }
        default:
            text.archivo(15).foregroundStyle(Color.ink).tint(Color.ink)
        }
    }
}

enum PolicyPage: String, Identifiable { case privacy, terms; var id: Self { self } }

struct PolicySheet: View {
    let page: PolicyPage
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        TallSheet {
            SheetTitle(text: page == .privacy ? String(localized: "Privacy policy") : String(localized: "Terms"))
            PolicyText(policy: page == .privacy ? .current : .terms)
        } foot: {
            Button("Done") { dismiss() }.buttonStyle(MainButton(outline: true))
        }
    }
}

// "By continuing, you agree to…". Its links open here, not on the website
struct LegalLine: View {
    let text: LocalizedStringKey
    @State private var open: PolicyPage?

    var body: some View {
        Text(text).archivo(13).foregroundStyle(Color.quiet).tint(Color.ink).multilineTextAlignment(.center)
            .environment(\.openURL, OpenURLAction { url in
                open = PolicyPage(rawValue: url.lastPathComponent)
                return .handled
            })
            .sheet(item: $open) { PolicySheet(page: $0) }
    }
}

// A date of birth in three boxes, which move on to the next as each fills up
struct BirthDateField: View {
    struct Typed: Equatable {
        var day = "", month = "", year = ""

        init(_ date: String? = nil) {
            let n = (date ?? "").split(separator: "-").map(String.init)
            if n.count == 3 { (year, month, day) = (n[0], n[1], n[2]) }
        }

        var isBlank: Bool { self == Typed() }
        var check: Result<String, ApiError> { BirthDate.check(day: day, month: month, year: year) }
        var date: String? { try? check.get() }
        var error: String? {
            guard case .failure(let error) = check else { return nil }
            return error.message
        }
    }
    private enum Box { case day, month, year }

    @Binding var typed: Typed
    var optional = false // left blank is fine
    var tried = false // the form was sent, so say what's wrong at once
    var jumps = true // to the first box when sent with something wrong here
    var hint: LocalizedStringKey?
    @State private var settled = false // they've stopped typing the year, the last box, so an error can show
    @FocusState private var focus: Box?

    var body: some View {
        let blank = optional && typed.isBlank, error = blank ? nil : typed.error, wrong = tried || settled ? error : nil
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text("Date of birth").archivo(14, weight: 500).foregroundStyle(Color.quiet)
                Spacer(minLength: 0)
                FieldMark(error: error != nil, shown: wrong != nil).opacity(blank ? 0 : 1)
            }
            HStack(spacing: 8) {
                box(.day, "Day", "DD", 2, \.day, wrong != nil)
                box(.month, "Month", "MM", 2, \.month, wrong != nil)
                box(.year, "Year", "YYYY", 4, \.year, wrong != nil)
            }
            .settling($settled, text: typed.year, focused: focus == .year, error: error)
            if let wrong { Text(wrong).archivo(13).foregroundStyle(Color.wrong) }
            if let hint { Text(hint).archivo(13).foregroundStyle(Color.quiet) }
        }
        .onChange(of: tried) { if jumps { focus = !tried ? focus : error == nil ? nil : .day } }
    }

    private func box(_ box: Box, _ label: LocalizedStringKey, _ example: String, _ length: Int, _ part: WritableKeyPath<Typed, String>, _ wrong: Bool) -> some View {
        CleanField(value: typed[keyPath: part], prompt: Text(verbatim: example).foregroundStyle(Color.quiet)) { text in
            String(text.filter { "0123456789".contains($0) }.prefix(length))
        } set: { text in
            typed[keyPath: part] = text
            if text.count == length, box != .year { focus = box == .day ? .month : .year }
        }
            .keyboardType(.numberPad).multilineTextAlignment(.center).focused($focus, equals: box)
            .archivo(16).foregroundStyle(Color.ink)
            .frame(minHeight: 48).box(wrong: wrong, focused: focus == box)
            .accessibilityLabel(label)
    }
}

// Before the app opens, once, for a member who never gave their date of birth: Apple and Google don't share it
struct AgeGate: View {
    @Environment(Session.self) private var session
    @State private var typed = BirthDateField.Typed()
    @State private var tried = false
    @State private var message = ""
    @State private var saving = false

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                PlateDots().padding(.bottom, 16)
                Text("One more thing").archivo(38, weight: 700, width: 75).foregroundStyle(Color.ink).multilineTextAlignment(.center).accessibilityAddTraits(.isHeader)
                Text(session.account?.firstName.map { "Hi \($0). When were you born?" } ?? "When were you born?")
                    .archivo(15).foregroundStyle(Color.quiet).multilineTextAlignment(.center).padding(.top, 8).padding(.bottom, 24)
                BirthDateField(typed: $typed, tried: tried, hint: "To check you're 16 or over, and to work out your calorie target.")
                    .padding(.bottom, 24)
                if !message.isEmpty {
                    Text(message).archivo(14).foregroundStyle(Color.wrong).multilineTextAlignment(.center).padding(.bottom, 16)
                }
                Button(saving ? "Saving…" : "Continue", action: save).buttonStyle(MainButton()).disabled(saving)
                LogOutButton { message = $0 }.padding(.top, 8)
            }
            .padding(.vertical, 40).padding(.horizontal, 28).panel()
            .frame(maxWidth: 432).padding(16).frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
        .defaultScrollAnchor(.center, for: .alignment)
        .background(Color.page)
        .onChange(of: typed) { tried = false }
    }

    private func save() {
        tried = true
        message = ""
        guard let date = typed.date else { return }
        saving = true
        Task {
            defer { saving = false }
            do { try await session.saveBirthDate(date) } catch { message = error.localizedDescription }
        }
    }
}

struct LogOutButton: View {
    var main = false // full width, with an outline
    let onError: (String) -> Void
    @Environment(Session.self) private var session
    @State private var loading = false

    var body: some View {
        let button = Button(loading ? "Logging out…" : "Log out") {
            loading = true
            Task {
                defer { loading = false }
                do { try await session.logOut() } catch { onError(error.localizedDescription) }
            }
        }
        .disabled(loading)
        if main { button.buttonStyle(MainButton(outline: true)) } else { button.buttonStyle(TextButton()) }
    }
}
