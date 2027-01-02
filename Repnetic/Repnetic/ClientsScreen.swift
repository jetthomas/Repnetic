import SwiftUI

// A PT's clients and the invites still waiting, with a box to invite someone by email
struct ClientsScreen: View {
    private enum Open: Identifiable {
        case more(Client), chat(ChatWith), stop(Client)
        var id: String {
            switch self {
            case .more(let c): "more-\(c.id)"
            case .chat(let c): "chat-\(c.id)"
            case .stop(let c): "stop-\(c.id)"
            }
        }
    }

    @Environment(Coaching.self) private var coaching
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var open: Open?
    @State private var email = ""
    @State private var tried = false
    @State private var inviting = false
    @State private var sent: String?
    @State private var invited = 0 // a fresh box after each one
    @State private var inviteFailed = ""
    @State private var ending = Saving()
    @State private var failed = ""
    @FocusState private var typing: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Clients").archivo(32, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
                invite
                list
            }
            .padding(16).frame(maxWidth: 672).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively).background(Color.page)
        .refreshable { await load() }
        .task { await load() }
        .sheet(item: $open, onDismiss: { Task { await load() } }) { sheet in // they may have ended it while it was open
            switch sheet {
            case .more(let c):
                MenuSheet(title: c.name ?? c.email, actions: [MenuAction(label: String(localized: "End coaching"), danger: true) { open = .stop(c) }]) {
                    Text(verbatim: c.email).archivo(15).foregroundStyle(Color.quiet)
                }
            case .chat(let with): ChatSheet(with: with)
            case .stop(let c) where c.isActive:
                ConfirmSheet(title: "Stop coaching \(c.name ?? "")?", message: "You’ll stop seeing their workouts, food and messages. Their routines stay theirs.", yes: "End") { ending.run { try await coaching.end(c) } }
            case .stop(let c):
                ConfirmSheet(title: "Cancel this invite?", message: "\(c.email) won’t see the invite any more.", yes: "Cancel invite") { ending.run { try await coaching.end(c) } }
            }
        }
    }

    private func load() async {
        do {
            try await coaching.loadClients()
            failed = ""
        } catch {
            if !Task.isCancelled, coaching.clients == nil { failed = error.localizedDescription }
        }
    }

    private func title(_ text: LocalizedStringKey) -> some View {
        Text(text).archivo(22, weight: 700, width: 75).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader)
    }

    // MARK: Inviting

    private var invite: some View {
        VStack(alignment: .leading, spacing: 12) {
            title("Invite a client")
            HStack(alignment: .fieldBox, spacing: 8) {
                FormBox(label: String(localized: "Client’s email"), value: email, kind: .email, prompt: "name@example.com", check: Check(error: LoginRules.emailError(email)), tried: tried) {
                    (email, sent) = ($0.trimmingCharacters(in: .whitespaces), nil)
                }
                .focused($typing).id(invited)
                Button(inviting ? "Sending…" : "Invite", action: send).buttonStyle(FilledPill()).disabled(inviting)
            }
            Text("If they’re new to Repnetic, it waits until they sign up with that email.").archivo(14).foregroundStyle(Color.quiet)
            // The same words whoever it is: the API never says whether they have an account
            if let sent { Text("Invite sent to \(sent). They’ll see it next time they open Repnetic.").archivo(14, weight: 500).foregroundStyle(Color.right) }
            if !inviteFailed.isEmpty { Text(verbatim: inviteFailed).archivo(14).foregroundStyle(Color.wrong) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).hero()
    }

    private func send() {
        (tried, sent, inviteFailed) = (true, nil, "")
        guard LoginRules.emailError(email) == nil else { return }
        (inviting, typing) = (true, false)
        Task {
            do {
                try await coaching.invite(email)
                (sent, email, tried) = (email, "", false)
                invited += 1
            } catch {
                inviteFailed = error.localizedDescription
            }
            inviting = false
        }
    }

    // MARK: The clients

    private var list: some View {
        VStack(alignment: .leading, spacing: 12) {
            title("Your clients")
            if !failed.isEmpty { LoadFailed(what: LocalizedStringKey(failed), retry: load) }
            if !ending.message.isEmpty { Text(verbatim: ending.message).archivo(14).foregroundStyle(Color.wrong) }
            if let clients = coaching.clients {
                if clients.isEmpty { Text("No clients yet. Invite one above.").archivo(14).foregroundStyle(Color.quiet).padding(.bottom, 12) }
                VStack(spacing: 0) { ForEach(clients) { row($0) } }
            } else if failed.isEmpty {
                Grey(height: 60, radius: 12).padding(.bottom, 12).accessibilityElement().accessibilityLabel("Loading")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(EdgeInsets(top: 20, leading: 20, bottom: 8, trailing: 20)).panel()
    }

    private func row(_ client: Client) -> some View {
        let new = coaching.unread(in: client.id), name = client.name ?? client.email
        // Side by side, or under each other in the largest text sizes
        return (typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))) {
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: name).archivo(16).foregroundStyle(Color.ink)
                if !client.isActive { Text("Invite sent \(shortDay(client.since))").archivo(13).foregroundStyle(Color.quiet).lineLimit(1) }
            }
            .frame(maxWidth: .infinity, alignment: .leading).accessibilityElement(children: .combine)
            HStack(spacing: 8) {
                if client.isActive {
                    Button { open = .more(client) } label: {
                        Image(systemName: "ellipsis").font(.system(size: 18, weight: .semibold)).foregroundStyle(Color.quiet).frame(width: 44, height: 44).contentShape(.rect)
                    }
                    .buttonStyle(.plain).disabled(ending.busy).accessibilityLabel("More for \(name)")
                    Button { open = .chat(ChatWith(id: client.id, name: name)) } label: {
                        Image(systemName: "bubble").font(.system(size: 18)).foregroundStyle(Color.ink).frame(width: 44, height: 44)
                            .overlay { Circle().strokeBorder(Color.fieldEdge) }.contentShape(.circle)
                            .overlay(alignment: .topTrailing) { CountBadge(count: new).offset(x: 4, y: -4) }
                    }
                    .buttonStyle(.plain).accessibilityLabel("Messages with \(name)").accessibilityValue(new > 0 ? "\(CountBadge.text(new)) new" : "")
                    NavigationLink("Open", value: AppPage.client(client.id)).buttonStyle(PillButton()).accessibilityLabel("Open \(name)")
                } else {
                    Button { open = .stop(client) } label: { Text("Cancel").foregroundStyle(Color.wrong) }.buttonStyle(SmallButton()).disabled(ending.busy).padding(.horizontal, 8)
                }
            }
            .fixedSize()
        }
        .padding(.vertical, 8).frame(minHeight: 72).overlay(alignment: .top) { Color.cardEdge.frame(height: 1) }
    }
}
