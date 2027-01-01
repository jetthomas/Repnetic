import Foundation
import Observation

// Something saved on this phone that hasn't reached the server
protocol Queued: Codable {
    associatedtype Body: Encodable
    var body: Body { get }
    var clientId: String { get } // the server stores each once, however many times it's sent
    var refused: String? { get set } // why the server won't take it
}

// One member's queue, sent oldest first, and kept under their id so on a shared phone nobody sends another's
@Observable
final class Outbox<Item: Queued> {
    private(set) var items: [Item]
    private(set) var isStuck = false // the last try got no answer

    @ObservationIgnored private let session: Session
    @ObservationIgnored private let userId: String
    @ObservationIgnored private let file: String
    @ObservationIgnored private let path: String
    @ObservationIgnored private let onSent: (Item) -> Void
    @ObservationIgnored private let onEmptied: () -> Void // once a round that sent something is over
    @ObservationIgnored private var sending = false
    @ObservationIgnored private var again = false // asked to send while already sending
    @ObservationIgnored private var retry: Task<Void, Never>?

    init(_ session: Session, file: String, path: String, onSent: @escaping (Item) -> Void = { _ in }, onEmptied: @escaping () -> Void) {
        (self.session, self.path, self.onSent, self.onEmptied) = (session, path, onSent, onEmptied)
        userId = session.userId
        self.file = "\(file)-\(session.userId)"
        items = Kept.read([Item].self, self.file) ?? []
    }

    var refused: Item? { items.first { $0.refused != nil } }
    var waiting: [Item] { items.filter { $0.refused == nil } }

    // False when the phone is full
    func add(_ item: Item) -> Bool {
        guard Kept.write(items + [item], file) else { return false }
        items.append(item)
        return true
    }

    func drop(_ item: Item) { keep(items.filter { $0.clientId != item.clientId }) }

    // Safe to call as often as you like
    func send() {
        guard !sending else { return again = true }
        sending = true
        Task {
            var sent = false
            repeat {
                again = false
                sent = await sendWaiting() || sent
            } while again
            sending = false
            if sent { onEmptied() }
        }
    }

    private func sendWaiting() async -> Bool {
        var sent = false
        for item in waiting {
            guard session.userId == userId else { return sent } // someone else has logged in
            do {
                try await session.send("POST", path, item.body)
                isStuck = false
                onSent(item)
                drop(item)
                sent = true
            } catch let error as ApiError {
                guard let status = error.status, (400..<500).contains(status), status != 401, status != 429 else {
                    // No signal, a busy server or an old login can heal, so all of it waits for the next try
                    if error.status != 401 { sendLater() }
                    return sent
                }
                // The server will never take it: kept until the member says what to do with it
                var bad = item
                bad.refused = error.message
                keep(items.map { $0.clientId == item.clientId ? bad : $0 })
            } catch {
                sendLater()
                return sent
            }
        }
        return sent
    }

    private func sendLater() {
        isStuck = true
        retry?.cancel()
        retry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(30))
            if !Task.isCancelled { self?.send() }
        }
    }

    private func keep(_ items: [Item]) {
        self.items = items
        Kept.write(items, file)
    }
}
