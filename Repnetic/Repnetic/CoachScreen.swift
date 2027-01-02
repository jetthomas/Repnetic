import SwiftUI

// A member's PT: who, since when, their messages, what they can see, and End. Once it has ended the messages stay here,
// to read or delete, and the tab goes with the last of them. `inAccount`: a page of Account, for a PT who has one too
struct CoachScreen: View {
    private enum Open: Identifiable {
        case chat(ChatWith), end(MyCoach.Pt), clear(MyCoach.Pt)
        var id: String {
            switch self {
            case .chat(let c): "chat-\(c.id)"
            case .end(let pt): "end-\(pt.id)"
            case .clear(let pt): "clear-\(pt.id)"
            }
        }
    }

    var inAccount = false
    @Environment(Coaching.self) private var coaching
    @Environment(\.dismiss) private var dismiss
    @State private var open: Open?
    @State private var busy = false
    @State private var message = ""
    @State private var failed = ""

    var body: some View {
        let mine = coaching.mine, pt = mine?.active, past = mine?.past ?? []
        // The page is one PT's: the one they have, or the only one they had
        let shown = pt ?? (past.count == 1 ? past[0] : nil)
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 4) {
                    if inAccount { Button("Back to Account") { dismiss() }.buttonStyle(TextButton(quiet: true)).padding(.top, -12).padding(.bottom, -4) }
                    Text(verbatim: shown?.name ?? String(localized: "Your PT")).archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                    if let since = pt?.since {
                        Text("Your PT since \(shortDay(since))").archivo(14).foregroundStyle(Color.quiet)
                    } else if let ended = shown?.endedAt {
                        Text("Ended \(shortDay(ended))").archivo(14).foregroundStyle(Color.quiet)
                    }
                }
                if !failed.isEmpty { LoadFailed(what: LocalizedStringKey(failed), retry: load) }
                if !message.isEmpty { Text(verbatim: message).archivo(14).foregroundStyle(Color.wrong) }
                if mine == nil, failed.isEmpty { Grey(height: 180, radius: 16).accessibilityElement().accessibilityLabel("Loading") }
                if let pt {
                    messages(pt)
                    sees(pt)
                }
                ForEach(past) { left($0, isPage: $0 == shown) }
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .background(Color.page)
        .refreshable { await load() }
        .task(id: coaching.news) { await load() } // the newest message, on the card
        .sheet(item: $open, onDismiss: { Task { await load() } }) { sheet in
            switch sheet {
            case .chat(let with): ChatSheet(with: with)
            case .end(let pt):
                ConfirmSheet(
                    title: "Stop being coached by \(pt.name)?",
                    message: "They’ll stop seeing your workouts, food and messages, and won’t be able to invite you again. Routines they made stay yours, and you can still read the messages.",
                    yes: "End") { run { try await coaching.endMine(pt) } }
            case .clear(let gone):
                ConfirmSheet(
                    title: "Delete your messages with \(gone.name)?",
                    message: pt != nil || past.count > 1 || inAccount ? "They go for good." : "They go for good, and the PT tab goes with them.",
                    yes: "Delete") {
                        run {
                            try await coaching.deleteChat(gone)
                            if inAccount, coaching.mine?.active == nil, coaching.mine?.past.isEmpty == true { dismiss() }
                        }
                    }
            }
        }
    }

    private func load() async {
        do {
            try await coaching.loadMine()
            failed = ""
        } catch {
            // Without signal, what's shown from last time says enough
            if !Task.isCancelled, coaching.mine == nil { failed = error.localizedDescription }
        }
    }

    private func run(_ work: @escaping () async throws -> Void) {
        (busy, message) = (true, "")
        Task {
            do { try await work() } catch { message = error.localizedDescription }
            busy = false
        }
    }

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
    }

    private func messages(_ pt: MyCoach.Pt) -> some View {
        let new = coaching.unread(in: pt.id)
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                title("Messages")
                Spacer()
                if new > 0 {
                    Text("\(CountBadge.text(new)) new").archivo(13, weight: 700).monospacedDigit().foregroundStyle(Color.white)
                        .padding(.horizontal, 12).padding(.vertical, 4).background(Color.plateRed, in: .capsule)
                }
            }
            if let last = pt.last {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(verbatim: last.mine ? String(localized: "You") : firstName(pt.name)).archivo(15, weight: 600).foregroundStyle(Color.ink)
                        Spacer()
                        Text(verbatim: Day.of(last.sentAt) == Day.today ? String(localized: "Today \(timeText(last.sentAt))") : shortDay(last.sentAt)).archivo(14).foregroundStyle(Color.quiet)
                    }
                    Text(verbatim: last.text.isEmpty ? String(localized: "Message deleted") : last.text).archivo(16).foregroundStyle(Color.quiet).lineLimit(3)
                }
                .accessibilityElement(children: .combine)
            } else {
                Text("No messages yet. Say hello, or ask \(firstName(pt.name)) a question.").archivo(14).foregroundStyle(Color.quiet)
            }
            Button("Open messages") { open = .chat(ChatWith(id: pt.id, name: pt.name)) }.buttonStyle(MainButton()).padding(.top, 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
    }

    private func sees(_ pt: MyCoach.Pt) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            title("What they can see")
            Text("Your workouts, food log and weigh-ins. They can change your routines and calorie targets. Your water, body measurements and profile photo stay private.")
                .archivo(14).foregroundStyle(Color.quiet)
            Text("Your messages are between you and \(firstName(pt.name)). The Repnetic team only reads them if one of you reports them.")
                .archivo(14).foregroundStyle(Color.quiet)
            Button { open = .end(pt) } label: { Text("End coaching").foregroundStyle(Color.wrong) }.buttonStyle(SmallButton()).disabled(busy).padding(.bottom, -8)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }

    private func left(_ pt: MyCoach.Pt, isPage: Bool) -> some View {
        let first = firstName(pt.name)
        return VStack(alignment: .leading, spacing: 12) {
            title(isPage ? "Messages" : "Messages with \(pt.name)")
            Text(isPage ? "\(first) can’t see these or write to you any more. They’re yours to keep or delete."
                : "Coaching ended \(shortDay(pt.endedAt ?? .now)). \(first) can’t see these or write to you any more. They’re yours to keep or delete.")
                .archivo(14).foregroundStyle(Color.quiet)
            HStack(spacing: 8) {
                Button { open = .clear(pt) } label: { Text("Delete").foregroundStyle(Color.wrong) }.buttonStyle(MainButton(outline: true)).disabled(busy)
                Button("Read messages") { open = .chat(ChatWith(id: pt.id, name: pt.name, past: true)) }.buttonStyle(MainButton(outline: true))
            }
            .padding(.top, 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).panel()
    }
}
