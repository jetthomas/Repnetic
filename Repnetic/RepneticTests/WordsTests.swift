import Foundation
import Testing
@testable import Repnetic

private let languages = ["ar", "de", "es", "fr", "hi", "ja", "mi", "pt", "zh-Hans"]

// A text with no translation, or one that lost the place for a number or a name, would only show on screen
@Test func everyTextIsInEveryLanguage() throws {
    func words(_ language: String) throws -> Bundle {
        let path = try #require(Bundle.main.path(forResource: language, ofType: "lproj"))
        return try #require(Bundle(path: path))
    }
    func keys(_ language: String) throws -> Set<String> {
        try ["strings", "stringsdict"].reduce(into: []) { all, type in
            let file = try #require(words(language).url(forResource: "Localizable", withExtension: type))
            let texts = try #require(NSDictionary(contentsOf: file) as? [String: Any])
            all.formUnion(texts.keys)
        }
    }
    func places(_ text: String) -> [String] { text.matches(of: /%(?:\d\$)?(lld|@)/).map { String($0.1) }.sorted() }
    let all = try languages.map(keys).reduce(into: Set()) { $0.formUnion($1) }
    #expect(all.count > 900)
    for language in languages {
        let missing = all.subtracting(try keys(language))
        #expect(missing == [], "\(language)")
        let said = try words(language)
        let file = try #require(said.url(forResource: "Localizable", withExtension: "strings"))
        let texts = try #require(NSDictionary(contentsOf: file) as? [String: String])
        // Some languages say the name once in the one that says it twice
        for (key, text) in texts where !places(key).isEmpty && !key.hasPrefix("Leave calories and macros blank") {
            #expect(places(text) == places(key), "\(language): \(key)")
        }
        // A count picks the form that goes with it, and keeps what else the text says
        for n in [0, 1, 2, 3, 11, 100] {
            let text = String(format: said.localizedString(forKey: "%lld sets, last %@", value: nil, table: nil), locale: Locale(identifier: language), n, "24 × 10")
            #expect(text.contains("24 × 10") && !text.contains("%"), "\(language) \(n): \(text)")
        }
    }
}
