import Testing
@testable import Repnetic

struct SwipeTests {
    @Test @MainActor func aRowRestsWhereTheFlickIsGoing() {
        #expect(SwipeToDelete.rest(20, speed: 0, of: 400) == 0)
        #expect(SwipeToDelete.rest(60, speed: 0, of: 400) == 88)
        #expect(SwipeToDelete.rest(260, speed: 0, of: 400) == 400) // past 60%: deletes
        #expect(SwipeToDelete.rest(100, speed: 1200, of: 400) == 400) // a flick
        #expect(SwipeToDelete.rest(100, speed: -800, of: 400) == 0) // flicked back
    }
}
