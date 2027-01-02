import SwiftUI

// The app's words are in Localizable.xcstrings, in every language the website has. It opens in the phone's own, or
// the one picked for it in the phone's Settings; any other language gets English
enum Words {
    // "de", as the API and the website call it
    nonisolated static let language = String((Bundle.main.preferredLocalizations.first ?? "en").prefix(2))
    // What it calls itself: "Deutsch"
    static var languageName: String { Locale(identifier: language).localizedString(forLanguageCode: language)?.capitalizedFirst ?? language }

    // In Arabic, dates and counts would come in Arabic digits beside weights in Western ones. The app uses Western ones,
    // as the website does. Not saved, so it has to run before anything asks for the locale
    static func useWesternDigits() {
        guard language == "ar" else { return }
        // Not Locale.current: it keeps its first answer
        var locale = Locale.Components(identifier: UserDefaults.standard.string(forKey: "AppleLocale") ?? language)
        locale.numberingSystem = .init("latn")
        var domain = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        domain["AppleLocale"] = Locale(components: locale).identifier
        UserDefaults.standard.setVolatileDomain(domain, forName: UserDefaults.argumentDomain)
    }

    // On to the next question. "Next" by itself is the day or month after, which some languages say another way
    static var nextStep: String { String(localized: "next-step", defaultValue: "Next") }
}

// A name the code, its files or the API has in English (a muscle, a food, a ready-made plan), in the app's language:
// Names.xcstrings, which the website's own translations are copied to
nonisolated func named(_ english: String) -> String { Bundle.main.localizedString(forKey: english, value: english, table: "Names") }

extension Food {
    // "Oats (30 g)" is found as "Oats"
    var translated: Food {
        var food = self
        food.name = named(name.withoutGrams) + name.dropFirst(name.withoutGrams.count)
        return food
    }
}

extension Recipe {
    var translated: Recipe {
        var recipe = self
        (recipe.name, recipe.method, recipe.foods) = (named(name), method.map(named), foods.map(\.translated))
        return recipe
    }
}

extension View {
    // An English name in a box starts at the right in Arabic, like what's around it. Older phones start it at the left
    @ViewBuilder func startsWithThePage() -> some View {
        if #available(iOS 26, *) { multilineTextAlignment(strategy: .layoutBased) } else { self }
    }
}
