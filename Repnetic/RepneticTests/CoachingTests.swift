import Foundation
import Testing
@testable import Repnetic

private func page(_ ids: Int..., more: Bool = false, ended: Bool = false, read: Int? = nil) -> ChatPage {
    ChatPage(messages: ids.map { ChatMessage(id: $0, mine: true, text: "\($0)", sentAt: .now, edited: false, readAt: $0 == read ? .now : nil) }, more: more, ended: ended)
}

// The same cases as the website's messages.test.js
struct CoachingTests {
    @Test func aFreshPageJoinsTheOlderOnesOpenedAndReplacesItsOwn() {
        let now = page(1, 2, 3, 4).adding(page(3, 4, 5, more: true, read: 3))
        #expect(now.messages.map(\.id) == [1, 2, 3, 4, 5])
        #expect(now.messages[2].readAt != nil)
        #expect(!now.more) // the oldest ones here are still the first of all
    }

    @Test func oneJustSentStaysWhenThePageWasAskedForBeforeIt() {
        #expect(page(1, 2).adding(page(1)).messages.map(\.id) == [1, 2])
        #expect(page(1, 2).adding(page()).messages.map(\.id) == [1, 2])
    }

    @Test func afterMoreThanAPageItStartsAgain() {
        #expect(page(1, 2).adding(page(60, 61, more: true)).messages.map(\.id) == [60, 61])
        #expect(page(1, 2).adding(page(3, 4)).messages.map(\.id) == [1, 2, 3, 4])
    }

    @Test func aChatThatEndedSaysSo() {
        #expect(page(1).adding(page(1, ended: true)).ended)
    }

    @Test func aSentMessageGoesInOnceInOrder() {
        #expect(page(1, 3).putting(page(2).messages[0]).messages.map(\.id) == [1, 2, 3])
        #expect(page(1, 3).putting(page(3).messages[0]).messages.map(\.id) == [1, 3])
    }

    @Test func daysReadAsPeopleSayThem() throws {
        let now = try #require(Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 22, hour: 9)))
        #expect(dayLine(now.addingTimeInterval(-8 * 3600), now: now) == String(localized: "Today"))
        #expect(dayLine(now.addingTimeInterval(-10 * 3600), now: now) == String(localized: "Yesterday"))
        #expect(dayLine(now.addingTimeInterval(-48 * 3600), now: now).contains("20"))
    }
}
