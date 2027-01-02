package com.jetthomas.repnetic

import android.content.Context
import android.content.res.Configuration
import android.content.res.Resources
import android.os.Build
import java.util.Locale
import kotlinx.serialization.json.Json

// The app's words are in res/values, and in values-xx for every other language the website has. It opens in the phone's
// own, or the one picked in Account > App; any other language gets English
object Words {
    class Language(val code: String, val name: String, usual: String) { // its own name for itself, and the locale for its dates and numbers
        val locale: Locale = Locale.forLanguageTag(usual)
    }

    val languages = listOf(
        Language("en", "English", "en-AU"), Language("mi", "Te reo Māori", "mi-NZ"), Language("es", "Español", "es-ES"), Language("fr", "Français", "fr-FR"),
        Language("de", "Deutsch", "de-DE"), Language("pt", "Português", "pt-BR"), Language("zh", "中文", "zh-CN"), Language("ja", "日本語", "ja-JP"),
        Language("hi", "हिन्दी", "hi-IN"), Language("ar", "العربية", "ar-u-nu-latn"), // the digits the rest of the app draws
    )

    var language = "en"
        private set
    var locale: Locale = Locale.getDefault() // for dates and numbers
        private set
    private var names = emptyMap<String, String>()

    // Called before anything with words in it opens: an activity, an alert, or a text read outside the screens
    fun config(context: Context): Configuration {
        val codes = languages.map { it.code }
        val picked = Settings(context).language
        val phones = Resources.getSystem().configuration.locales.getFirstMatch(codes.toTypedArray()) ?: Locale.ENGLISH
        val code = picked.takeIf { it in codes } ?: phones.language.takeIf { it in codes } ?: "en"
        val usual = languages.first { it.code == code }.locale
        // The phone's own way of writing dates and numbers when it's in this language, such as British English
        val locale = if (phones.language == code && code != "ar") phones else usual
        if (code != language) names = emptyMap()
        language = code
        this.locale = if (code == "mi" && Build.VERSION.SDK_INT < 30) Locale.forLanguageTag("en-NZ") else locale // older ones can't write a date in Māori
        return Configuration().apply {
            fontScale = 0f // the phone's
            setLocale(locale)
        }
    }

    fun context(base: Context): Context = base.createConfigurationContext(config(base)).also(::readNames)

    fun readNames(context: Context) {
        if (language != "en" && names.isEmpty()) names = context.resources.openRawResource(R.raw.names).use { Json.decodeFromString(it.readBytes().decodeToString()) }
    }

    // A name the code, its files or the API has in English (a muscle, a food, a ready-made plan): raw-xx/names.json,
    // copied from the website's own translations
    fun named(english: String) = names[english] ?: english
}

fun named(english: String) = Words.named(english)

// "Oats (30 g)" is found as "Oats"
val Food.translated get() = copy(name = named(name.withoutGrams) + name.removePrefix(name.withoutGrams))
val Recipe.translated get() = copy(name = named(name), method = method?.let(::named), foods = foods.map { it.translated })
