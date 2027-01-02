package com.jetthomas.repnetic

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun page(vararg ids: Int, more: Boolean = false, ended: Boolean = false, read: Int? = null) =
    ChatPage(ids.map { ChatMessage(it, true, "$it", "2026-12-22T09:00:00Z", false, if (it == read) "2026-12-22T09:01:00Z" else null) }, more, ended)

private val ChatPage.ids get() = messages.map { it.id }

// The same cases as the website's messages.test.js, and sending when there's no signal
class CoachingTest {
    @Test fun `a fresh page joins the older ones opened, and replaces its own`() {
        val now = page(1, 2, 3, 4).adding(page(3, 4, 5, more = true, read = 3))
        assertEquals(listOf(1, 2, 3, 4, 5), now.ids)
        assertNotNull(now.messages[2].readAt)
        assertFalse(now.more) // the oldest ones here are still the first of all
    }

    @Test fun `one just sent stays when the page was asked for before it`() {
        assertEquals(listOf(1, 2), page(1, 2).adding(page(1)).ids)
        assertEquals(listOf(1, 2), page(1, 2).adding(page()).ids)
    }

    @Test fun `after more than a page has come in, it starts again rather than leave a gap`() {
        assertEquals(listOf(60, 61), page(1, 2).adding(page(60, 61, more = true)).ids)
        assertEquals(listOf(1, 2, 3, 4), page(1, 2).adding(page(3, 4)).ids)
    }

    @Test fun `a chat that ended says so`() = assertTrue(page(1).adding(page(1, ended = true)).ended)

    @Test fun `a sent message goes in once, in order`() {
        assertEquals(listOf(1, 2, 3), page(1, 3).putting(page(2).messages[0]).ids)
        assertEquals(listOf(1, 3), page(1, 3).putting(page(3).messages[0]).ids)
    }

    @Test fun `one that didn't send waits, and goes as the same message when it's tried again`() {
        var hasSignal = false
        val sent = mutableListOf<String>()
        val chat = Chat(7, CoroutineScope(Dispatchers.Unconfined)) { _, _, body, _ ->
            if (!hasSignal) throw ApiError(null, null)
            sent += body!!
            """{"id":${sent.size},"mine":true,"text":"Hi","sentAt":"2026-12-22T09:00:00Z","edited":false}"""
        }
        chat.send("Hi")
        val waiting = chat.waiting.single()
        assertNull(waiting.error!!.status)
        hasSignal = true
        chat.deliver(waiting)
        assertTrue(chat.waiting.isEmpty())
        assertEquals(1, chat.messages.size)
        assertTrue(sent.single().contains(waiting.id))
    }
}
