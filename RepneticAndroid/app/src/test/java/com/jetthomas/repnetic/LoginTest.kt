package com.jetthomas.repnetic

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class LoginTest {
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply { start() }
    private val api = Api("http://127.0.0.1:${server.address.port}/api")

    @After fun stop() = server.stop(0)

    private fun answer(path: String, status: Int, type: String, body: String, cookies: List<String> = emptyList(), seen: (HttpExchange) -> Unit = {}) {
        server.createContext("/api$path") { call ->
            seen(call)
            call.responseHeaders.add("Content-Type", type)
            cookies.forEach { call.responseHeaders.add("Set-Cookie", it) }
            call.sendResponseHeaders(status, body.toByteArray().size.toLong())
            call.responseBody.use { it.write(body.toByteArray()) }
        }
    }

    private fun failing(call: suspend () -> Unit) = assertThrows(ApiError::class.java) { runBlocking { call() } }

    @Test fun `a login sends what the API reads and keeps its cookie`() {
        var sent = JSONObject()
        answer(
            "/auth/login", 200, "application/json", """{"accessToken":"tok","challenge":null}""",
            listOf("__cf_bm=x; Path=/", "refresh=abc.def; HttpOnly; Secure; Max-Age=2592000"),
        ) { sent = JSONObject(it.requestBody.readBytes().decodeToString()) }
        val login = runBlocking { api.login("a@b.co", "pä\"ss", true, "cap") } as LoginAnswer.LoggedIn
        assertEquals("tok", login.accessToken)
        assertEquals("abc.def", login.cookie)
        assertEquals(setOf("email", "password", "remember", "captcha"), sent.keys().asSequence().toSet())
        assertEquals("pä\"ss", sent.getString("password"))
        assertEquals("cap", sent.getString("captcha"))
    }

    @Test fun `a sign-up sends what the API reads, and no yes to emails by itself`() {
        var sent = JSONObject()
        answer("/auth/register", 200, "application/json", "") { sent = JSONObject(it.requestBody.readBytes().decodeToString()) }
        runBlocking { api.post("/auth/register", NewMember(" Sam ", "Taylor", "Barbell-9 ", BirthDate("3", "9", "1990")).sent("s@b.co", "cap")) }
        assertEquals(setOf("firstName", "lastName", "email", "password", "birthDate", "marketing", "captcha"), sent.keys().asSequence().toSet())
        assertEquals(listOf("Sam", "1990-09-03", "Barbell-9 ", false), listOf("firstName", "birthDate", "password", "marketing").map(sent::get))
    }

    @Test fun `two-factor asks for a code`() {
        answer("/auth/login", 200, "application/json", """{"accessToken":null,"challenge":"ch"}""")
        assertEquals("ch", (runBlocking { api.login("a@b.co", "x", true, "") } as LoginAnswer.NeedsCode).challenge)
    }

    @Test fun `Apple's sign-in sends the name, its code and that it's from Android`() {
        val state = "s1"
        val user = """{"name":{"firstName":"Zoë","lastName":"Lee"},"email":"z@b.co"}"""
        val proof = appleProof(state, mapOf("state" to state, "id_token" to "tok", "code" to "c", "user" to user)::get)!!
        var sent = JSONObject()
        answer("/auth/social", 200, "application/json", """{"accessToken":"a","challenge":null}""") {
            sent = JSONObject(it.requestBody.readBytes().decodeToString())
        }
        runBlocking { api.social(proof, remember = true, reactivate = false, password = null) }
        val expected = mapOf(
            "provider" to "apple", "idToken" to "tok", "code" to "c", "firstName" to "Zoë", "lastName" to "Lee",
            "android" to true, "remember" to true, "reactivate" to false,
        )
        assertEquals(expected, sent.keys().asSequence().associateWith(sent::get))
    }

    @Test fun `only the answer this app asked Apple for is taken`() {
        val answer = mapOf("state" to "s1", "id_token" to "tok")
        assertNull(appleProof(null, answer::get))
        assertNull(appleProof("s2", answer::get))
        assertNull(appleProof("s1", mapOf("state" to "s1", "error" to "user_cancelled_authorize")::get))
        assertEquals("tok", appleProof("s1", answer::get)?.idToken)
        assertEquals("tok", appleProof("s1", (answer + ("user" to "not json"))::get)?.idToken)
    }

    @Test fun `an answer that isn't the API's is an error, not a login`() {
        answer("/auth/login", 200, "text/html", "<html>Hotel Wi-Fi: log in</html>")
        assertEquals(200, failing { api.login("a@b.co", "x", true, "") }.status)
        answer("/auth/refresh", 200, "application/json", "{}")
        assertEquals(200, failing { api.refresh("abc") }.status)
    }

    @Test fun `not staying logged in keeps no cookie`() {
        assertNull(Api.refreshCookie(listOf("refresh=; HttpOnly; Max-Age=0")))
        assertNull(Api.refreshCookie(emptyList()))
    }

    @Test fun `the saved login goes back as the cookie`() {
        var cookie: String? = null
        answer("/auth/refresh", 200, "application/json", """{"accessToken":"new"}""") { cookie = it.requestHeaders.getFirst("Cookie") }
        assertEquals("new", runBlocking { api.refresh("abc.def") }.accessToken)
        assertEquals("refresh=abc.def", cookie)
    }

    @Test fun `only the API's own words are shown`() {
        answer("/auth/login", 401, "text/plain; charset=utf-8", "Wrong email or password.")
        val wrong = failing { api.login("a@b.co", "x", true, "") }
        assertEquals(401, wrong.status)
        assertEquals("Wrong email or password.", wrong.message)
        answer("/auth/logout", 502, "text/html", "<html>Bad gateway</html>")
        val down = failing { api.logout("tok") }
        assertEquals(502, down.status)
        assertNull(down.message)
    }

    @Test fun `a log out from over an hour ago reaches the server with the saved login`() {
        val asked = mutableListOf<String>()
        server.createContext("/api/auth/logout") { call ->
            asked += call.requestHeaders.getFirst("Authorization").orEmpty()
            call.sendResponseHeaders(if (asked.last() == "Bearer new") 200 else 401, -1)
            call.close()
        }
        answer("/auth/refresh", 200, "application/json", """{"accessToken":"new"}""") { asked += it.requestHeaders.getFirst("Cookie") }
        assertTrue(runBlocking { api.end("old", "abc") })
        assertEquals(listOf("Bearer old", "refresh=abc", "Bearer new"), asked)
    }

    @Test fun `a log out stays owed until the server has answered, and a session already over is done`() {
        answer("/auth/logout", 401, "text/plain", "Not signed in")
        assertTrue(runBlocking { api.end("old", null) })
        answer("/auth/refresh", 502, "text/html", "<html>Bad gateway</html>")
        assertFalse(runBlocking { api.end("old", "abc") })
        server.removeContext("/api/auth/refresh")
        answer("/auth/refresh", 401, "text/plain", "Not signed in")
        assertTrue(runBlocking { api.end("old", "abc") })
        server.stop(0)
        assertFalse(runBlocking { api.end("old", "abc") })
    }

    @Test fun `no answer is not a status, so nobody is logged out by it`() {
        server.stop(0)
        assertNull(failing { api.refresh("abc") }.status)
    }

    @Test fun `emails follow the website's rule`() {
        for (good in listOf("a@b.co", "first.last+x@mail.example.com")) assertNull(good, LoginRules.emailError(good))
        for (bad in listOf("", "a", "a@b", "a@.co", "a@b.", "a b@c.co", "a@@b.co", " a@b.co")) assertTrue(bad, LoginRules.emailError(bad) != null)
    }

    @Test fun `codes lose what they can't hold`() {
        assertEquals("123456", LoginRules.cleanCode("123 456 7", false))
        assertEquals("K7MQX-3RHPA", LoginRules.cleanCode("k7mqx-3rhpa ", true))
        assertNull(LoginRules.codeError("123456", false))
        assertTrue(LoginRules.codeError("123456", true) != null)
    }
}
