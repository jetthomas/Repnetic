import SwiftUI

// Whose messages to open. `past`: known to have ended
struct ChatWith: Identifiable {
    var id: Int
    var name: String
    var past = false
}

// How many are new, in red
struct CountBadge: View {
    let count: Int

    static func text(_ count: Int) -> String { count > 99 ? "99+" : String(count) }

    var body: some View {
        if count > 0 {
            Text(verbatim: Self.text(count)).archivo(12, weight: 700).monospacedDigit().foregroundStyle(Color.white).lineLimit(1)
                .padding(.horizontal, 5).frame(minWidth: 20, minHeight: 20).background(Color.plateRed, in: .capsule).dynamicTypeSize(...DynamicTypeSize.xxLarge)
                .accessibilityHidden(true) // what it's on says it
        }
    }
}

// The messages between a PT and a client, the same for both
struct ChatSheet: View {
    private enum Open: Identifiable { case menu(ChatMessage), delete(ChatMessage), report; var id: String { "\(self)" } }
    private struct Editing { var id: Int, was, text: String }

    let with: ChatWith
    @Environment(Coaching.self) private var coaching
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @State private var open: Open?
    @State private var editing: Editing?
    @State private var changing = false
    @State private var loadingOlder = false
    @State private var reported = false
    @State private var message = ""
    @State private var place = ScrollPosition(edge: .bottom)
    @FocusState private var typing: Bool

    private var first: String { firstName(with.name) }

    var body: some View {
        let chat = coaching.chat(with.id), ended = with.past || chat.page?.ended == true
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text(verbatim: with.name).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
                if !chat.messages.isEmpty, !chat.gone { Button("Report") { open = .report }.buttonStyle(TextButton(quiet: true)).padding(.horizontal, 8) }
                Button("Close") { dismiss() }.buttonStyle(PillButton())
            }
            .padding(EdgeInsets(top: 28, leading: 20, bottom: 12, trailing: 20))
            ScrollViewReader { scroll in
                list(chat, canWrite: !chat.gone && !ended)
                    .onChange(of: chat.unsent.count) { if $1 > $0 { withAnimation(.move) { place.scrollTo(edge: .bottom) } } }
                    .sensoryFeedback(.impact(weight: .light), trigger: chat.unsent.count) { $1 > $0 }
                    // The ones being read stay where they are, with the older ones over them
                    .onChange(of: chat.messages.first?.id) { was, _ in if let was, chat.messages.contains(where: { $0.id == was }) { scroll.scrollTo(was, anchor: .top) } }
            }
            foot(chat, ended: ended)
        }
        .frame(maxWidth: 672).frame(maxWidth: .infinity, maxHeight: .infinity)
        .presentationDetents([.large]).presentationDragIndicator(.visible).presentationBackground(Color.card)
        // As it opens, back on screen, and as something happens in a chat. Not while the phone is away: nobody has read them
        .task(id: "\(coaching.news) \(scenePhase == .active)") {
            if scenePhase == .active { await chat.look { coaching.hasRead(with.id) } }
        }
        .sheet(item: $open) { sheet in
            switch sheet {
            case .menu(let m):
                MenuSheet(title: "“\(short(m.text))”", actions: [
                    MenuAction(label: String(localized: "Edit")) {
                        editing = Editing(id: m.id, was: m.text, text: m.text)
                        typing = true
                    },
                    MenuAction(label: String(localized: "Delete"), danger: true) { open = .delete(m) },
                ])
            case .delete(let m):
                ConfirmSheet(
                    title: "Delete this message?", message: "\(seen(m.id)) It goes for both of you, and the chat will say “\(String(localized: "Message deleted"))” in its place.",
                    yes: "Delete") {
                        if editing?.id == m.id { editing = nil }
                        change { try await chat.delete(m.id) }
                    }
            case .report: ReportSheet(name: with.name, send: chat.report) { reported = true }
            }
        }
    }

    // Enough of a message to know it by
    private func short(_ text: String) -> String { text.count > 40 ? text.prefix(40).trimmingCharacters(in: .whitespacesAndNewlines) + "…" : text }

    // "May have": they could have opened it since the last look
    private func seen(_ id: Int) -> String {
        coaching.chat(with.id).messages.first { $0.id == id }?.readAt == nil
            ? String(localized: "\(first) may have already seen this message.") : String(localized: "\(first) has already read this message.")
    }

    private func change(_ action: @escaping () async throws -> Void) {
        (changing, message) = (true, "")
        Task {
            do { try await action() } catch { message = error.localizedDescription }
            changing = false
        }
    }

    // MARK: What's been said

    private func list(_ chat: Chat, canWrite: Bool) -> some View {
        ZStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    if !chat.gone {
                        if chat.page?.more == true {
                            Button(loadingOlder ? "Loading…" : "Show earlier messages") { showOlder(chat) }
                                .buttonStyle(TextButton(quiet: true)).frame(maxWidth: .infinity).disabled(loadingOlder)
                        }
                        bubbles(chat.messages, canWrite: canWrite)
                        ForEach(chat.waiting) { m in
                            bubble(m.text, mine: true, end: true)
                            if let error = m.error {
                                HStack(spacing: 16) {
                                    Text(verbatim: error).archivo(13).foregroundStyle(Color.wrong)
                                    if canWrite { Button("Try again") { chat.deliver(m.id) }.buttonStyle(SmallButton()) }
                                    Button("Delete") { chat.drop(m.id) }.buttonStyle(SmallButton())
                                }
                                .frame(maxWidth: .infinity, alignment: .trailing).padding(.horizontal, 4)
                            } else {
                                under("Sending…", mine: true)
                            }
                        }
                    }
                }
                .padding(.horizontal, 20).padding(.bottom, 8)
            }
            .scrollPosition($place).defaultScrollAnchor(.bottom).scrollDismissesKeyboard(.interactively)
            .accessibilityLabel("Messages")
            // Over it and not its `.overlay`: with nothing in the scroll view, that isn't drawn
            ZStack {
                if chat.gone { Text("This chat has ended.") } else if chat.messages.isEmpty, chat.waiting.isEmpty {
                    if chat.page != nil { Text("No messages yet. Say hello to \(first).") } else if chat.error.isEmpty { Text("Loading messages…") }
                }
            }
            .archivo(15).foregroundStyle(Color.quiet).multilineTextAlignment(.center).padding(.horizontal, 20)
        }
    }

    private func bubbles(_ all: [ChatMessage], canWrite: Bool) -> some View {
        let days = all.map { dayLine($0.sentAt) }
        // "Read" goes under the last of the member's own that was, "Sent" under the last of all until it is
        let lastRead = all.last { $0.mine && !$0.text.isEmpty && $0.readAt != nil }?.id, lastMine = all.last { $0.mine && !$0.text.isEmpty }?.id
        return ForEach(Array(all.enumerated()), id: \.element.id) { i, m in
            let end = i + 1 == all.count || all[i + 1].mine != m.mine || days[i + 1] != days[i]
            VStack(alignment: .leading, spacing: 4) {
                if i == 0 || days[i - 1] != days[i] {
                    Text(verbatim: days[i]).archivo(13).foregroundStyle(Color.quiet).frame(maxWidth: .infinity).padding(.top, 14).padding(.bottom, 4).accessibilityAddTraits(.isHeader)
                }
                bubble(m.text, mine: m.mine, end: end, more: m.mine && !m.text.isEmpty && canWrite ? { open = .menu(m) } : nil)
                let receipt = m.id == lastRead ? m.readAt.map { String(localized: "Read \(timeText($0))") } : m.id == lastMine ? String(localized: "Sent") : nil
                let edited = m.edited && !m.text.isEmpty
                if end || receipt != nil || edited {
                    HStack(spacing: 12) {
                        if end { Text(verbatim: timeText(m.sentAt)) }
                        if edited { Text("Edited") }
                        if let receipt { Text(verbatim: receipt).archivo(12, weight: 600).foregroundStyle(Color.ink) }
                    }
                    .archivo(12).foregroundStyle(Color.quiet).padding(.horizontal, 4).padding(.bottom, 8)
                    .frame(maxWidth: .infinity, alignment: m.mine ? .trailing : .leading)
                }
            }
        }
    }

    private func bubble(_ text: String, mine: Bool, end: Bool, more: (() -> Void)? = nil) -> some View {
        let gone = text.isEmpty, tail: CGFloat = end ? 4 : 20
        let shape = UnevenRoundedRectangle(topLeadingRadius: 20, bottomLeadingRadius: mine ? 20 : tail, bottomTrailingRadius: mine ? tail : 20, topTrailingRadius: 20)
        return HStack(spacing: 0) {
            if mine { Spacer(minLength: more == nil ? 64 : 20) }
            if let more {
                Button(action: more) {
                    Image(systemName: "ellipsis").font(.system(size: 16, weight: .semibold)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                }
                .buttonStyle(.plain).padding(.vertical, -2).accessibilityLabel("More for “\(short(text))”")
            }
            Text(verbatim: gone ? String(localized: "Message deleted") : text).archivo(16)
                .foregroundStyle(gone ? Color.quiet : mine ? Color.onInk : Color.ink)
                .padding(.horizontal, 16).padding(.vertical, 9)
                .background(gone ? Color.clear : mine ? Color.ink : Color.muted, in: shape)
                .overlay { if gone { shape.stroke(Color.cardEdge) } }
                .accessibilityLabel(Text(verbatim: "\(mine ? String(localized: "You") : first): \(gone ? String(localized: "Message deleted") : text)"))
            if !mine { Spacer(minLength: 64) }
        }
    }

    private func under(_ text: LocalizedStringKey, mine: Bool) -> some View {
        Text(text).archivo(12).foregroundStyle(Color.quiet).padding(.horizontal, 4).padding(.bottom, 8).frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
    }

    private func showOlder(_ chat: Chat) {
        (loadingOlder, message) = (true, "")
        Task {
            do { try await chat.loadOlder() } catch { message = error.localizedDescription }
            loadingOlder = false
        }
    }

    // MARK: Writing one

    private func foot(_ chat: Chat, ended: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if !chat.gone, !chat.error.isEmpty { Text(verbatim: chat.error).archivo(14).foregroundStyle(Color.wrong) }
            if reported { Text("Report sent. We’ll read it and email you.").archivo(14, weight: 500).foregroundStyle(Color.right) }
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            if ended {
                Text("Coaching has ended, so no new messages.").archivo(14).foregroundStyle(Color.quiet).multilineTextAlignment(.center).frame(maxWidth: .infinity)
            } else if !chat.gone {
                if let editing {
                    HStack(spacing: 12) {
                        Text("\(Text("Editing.").fontWeight(.semibold).foregroundStyle(Color.ink)) \(seen(editing.id))").archivo(13).foregroundStyle(Color.quiet)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Button("Cancel") { (self.editing, message) = (nil, "") }.buttonStyle(SmallButton())
                    }
                }
                write(chat)
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 12)
        .overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
    }

    @ViewBuilder private func write(_ chat: Chat) -> some View {
        let text = Binding { editing?.text ?? chat.text } set: { new in
            let new = String(new.prefix(2000))
            if editing == nil { chat.text = new } else { editing?.text = new }
        }
        let words = text.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines), left = 2000 - text.wrappedValue.count
        HStack(alignment: .bottom, spacing: 8) {
            TextField("", text: text, prompt: Text("Message \(first)").foregroundStyle(Color.quiet), axis: .vertical)
                .focused($typing).lineLimit(1...6).archivo(16).foregroundStyle(Color.ink)
                .padding(.horizontal, 16).padding(.vertical, 11).frame(minHeight: 46)
                .background(Color.inset, in: .rect(cornerRadius: 22))
                .overlay { RoundedRectangle(cornerRadius: 22).strokeBorder(typing ? Color.ink : Color.fieldEdge, lineWidth: typing ? 2 : 1).allowsHitTesting(false) }
                .contentShape(.rect).onTapGesture { typing = true }
                .accessibilityLabel(editing == nil ? "Message \(first)" : "Edit your message")
            Button(editing == nil ? "Send" : "Save") { send(chat, words) }
                .buttonStyle(FilledPill()).disabled(words.isEmpty || editing != nil && changing)
        }
        if left < 100 { Text("\(left) characters left").archivo(13).foregroundStyle(Color.quiet) }
    }

    private func send(_ chat: Chat, _ words: String) {
        if let now = editing {
            if words == now.was { return editing = nil }
            return change {
                try await chat.edit(now.id, words)
                editing = nil
            }
        }
        (chat.text, reported) = ("", false)
        chat.send(words)
    }
}

// The one button of a row that does what the row is for
struct FilledPill: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.archivo(15, weight: 600).foregroundStyle(Color.onInk).padding(.horizontal, 20).frame(minHeight: 46)
            .background(Color.ink, in: .capsule).contentShape(.capsule).opacity(!isEnabled || configuration.isPressed ? 0.5 : 1)
    }
}

// Sends the last messages to the Repnetic team, with a reason if they give one
private struct ReportSheet: View {
    let name: String
    let send: (String) async throws -> Void
    let sent: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var why = ""
    @State private var sending = false
    @State private var message = ""
    @FocusState private var typing: Bool

    var body: some View {
        TallSheet(fits: true) {
            SheetTitle(text: String(localized: "Report \(name)?"))
            Text("The last 50 messages here go to the Repnetic team to read. \(firstName(name)) isn’t told.").archivo(15).foregroundStyle(Color.quiet)
            labelled("What’s wrong? (optional)") {
                CleanField(value: why, axis: .vertical) { String($0.prefix(1000)) } set: { why = $0 }
                    .focused($typing).lineLimit(3...8).archivo(16).foregroundStyle(Color.ink).padding(12).box(wrong: false, focused: typing)
                    .contentShape(.rect).onTapGesture { typing = true }.accessibilityLabel("What’s wrong? (optional)")
            }
        } foot: {
            if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
            HStack(spacing: 8) {
                Button("Cancel") { dismiss() }.buttonStyle(MainButton(outline: true))
                Button(sending ? "Sending…" : "Send report") {
                    (sending, message) = (true, "")
                    Task {
                        defer { sending = false }
                        do {
                            try await send(why)
                            sent()
                            dismiss()
                        } catch {
                            message = error.localizedDescription
                        }
                    }
                }
                .buttonStyle(MainButton()).disabled(sending)
            }
        }
    }
}
