package com.jetthomas.repnetic

import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AccountTest {
    private val friday = LocalDateTime.of(2027, 1, 1, 12, 0)

    @Test fun `a reminder comes on the next of its days, and not once it's done today`() {
        assertEquals(LocalDateTime.of(2027, 1, 1, 18, 30), Alerts.next("135", 18 * 60 + 30, false, friday))
        assertEquals(LocalDateTime.of(2027, 1, 4, 18, 30), Alerts.next("135", 18 * 60 + 30, true, friday)) // trained already
        assertEquals(LocalDateTime.of(2027, 1, 4, 7, 0), Alerts.next("135", 7 * 60, false, friday)) // 7 has gone by
        assertEquals(LocalDateTime.of(2027, 1, 8, 7, 0), Alerts.next("5", 7 * 60, false, friday)) // the same day next week
        assertNull(Alerts.next("", 7 * 60, false, friday))
    }

    @Test fun `a new password needs 10 characters and a symbol`() {
        assertEquals(R.string.new_password_missing, NewPassword.error(""))
        assertEquals(R.string.password_short, NewPassword.error("Barbell!"))
        assertEquals(R.string.password_no_symbol, NewPassword.error("barbell1234"))
        assertEquals(R.string.password_too_long, NewPassword.error("a!".repeat(65)))
        assertNull(NewPassword.error("barbell 1234"))
        assertFalse(NewPassword.isLong("12345678😀")) // an emoji is one
        assertTrue(NewPassword.hasSymbol("é"))
    }
}
