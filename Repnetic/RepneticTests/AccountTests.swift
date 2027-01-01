import Foundation
import Testing
import UIKit
@testable import Repnetic

@Test func remindersSkipToday() {
    let friday = CsvFile.date("2027-01-01 12:00")!
    func plan(_ days: String?, _ at: Int, weighs: Bool = false, trained: Bool = false, weighed: Bool = false) -> [Alerts.Alert] {
        Alerts.plan(.init(days: days, trainAt: at, weighs: weighs, weighAt: 7 * 60), trained: trained, weighed: weighed, now: friday)
    }
    #expect(plan("135", 18 * 60 + 30).prefix(2).map(\.at) == ["2027-01-01 18:30", "2027-01-04 18:30"].map { CsvFile.date($0)! })
    #expect(plan("135", 18 * 60 + 30, trained: true).first?.at == CsvFile.date("2027-01-04 18:30"))
    #expect(plan("135", 7 * 60).first?.at == CsvFile.date("2027-01-04 07:00")) // 7 has gone by
    #expect(plan(nil, 0, weighs: true).first == .init(kind: .weigh, at: CsvFile.date("2027-01-02 07:00")!))
    #expect(plan("1234567", 18 * 60, weighs: true).count <= 62) // iPhone keeps 64, and a rest needs one
    #expect(plan(nil, 0).isEmpty)
}

@Test func aNewPasswordNeedsTenCharactersAndASymbol() {
    #expect(NewPassword.error("barbell 1234") == nil)
    for bad in ["", "Barbell!", "barbell1234", String(repeating: "a!", count: 65)] { #expect(NewPassword.error(bad) != nil) }
    #expect(!NewPassword.isLong("12345678😀")) // an emoji is one
    #expect(NewPassword.hasSymbol("é"))
}

@Test func aPhotoIsCutToASmallSquare() throws {
    let wide = UIGraphicsImageRenderer(size: CGSize(width: 900, height: 300)).jpegData(withCompressionQuality: 1) { $0.fill(CGRect(x: 0, y: 0, width: 900, height: 300)) }
    let square = try #require(avatar(wide).flatMap(UIImage.init))
    #expect(square.size == CGSize(width: 256, height: 256))
    #expect(avatar(Data("not a photo".utf8)) == nil)
}
