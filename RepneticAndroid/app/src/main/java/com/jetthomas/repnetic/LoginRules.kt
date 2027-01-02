package com.jetthomas.repnetic

import androidx.annotation.StringRes

// What each box must hold: the website's rules (EmailField.jsx, TotpField.jsx). null: nothing wrong
object LoginRules {
    private val looksLikeEmail = Regex("""[^@\s]+@[^@\s.][^@\s]*\.[^@\s]*[^@\s.]""")

    @StringRes
    fun emailError(email: String): Int? = when {
        email.isEmpty() -> R.string.email_missing
        looksLikeEmail.matches(email) -> null
        else -> R.string.email_wrong
    }

    @StringRes
    fun codeError(code: String, recovery: Boolean): Int? = when {
        code.length == (if (recovery) 11 else 6) -> null
        recovery -> R.string.recovery_code_wrong
        else -> R.string.code_wrong
    }

    // Drops anything a code can't hold, such as the space in a pasted "123 456"
    fun cleanCode(code: String, recovery: Boolean): String = code.uppercase()
        .filter { it in '0'..'9' || recovery && (it in 'A'..'Z' || it == '-') }
        .take(if (recovery) 11 else 6)
}
