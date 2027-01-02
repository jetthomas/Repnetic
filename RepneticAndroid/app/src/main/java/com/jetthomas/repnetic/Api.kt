package com.jetthomas.repnetic

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

// status null: no answer at all. message null: nothing from the API to show the member
class ApiError(val status: Int?, message: String?) : Exception(message)

sealed interface LoginAnswer {
    // cookie: the "Stay logged in" one, null when not staying
    class LoggedIn(val accessToken: String, val cookie: String?, val isAdmin: Boolean = false, val twoFactor: Boolean = false) : LoginAnswer

    // Two-factor is on: answer the challenge with a code
    class NeedsCode(val challenge: String) : LoginAnswer
}

// The calls to the Rust API
class Api(private val base: String = BuildConfig.API) {
    suspend fun login(email: String, password: String, remember: Boolean, captcha: String) = signIn(
        "/auth/login",
        JSONObject().put("email", email).put("password", password).put("remember", remember).put("captcha", captcha),
    )

    suspend fun verify(challenge: String, code: String, remember: Boolean) = signIn(
        "/auth/2fa/verify",
        JSONObject().put("challenge", challenge).put("code", code).put("remember", remember),
    )

    // password: the account's, to add this sign-in to it. reactivate: switches a deactivated account back on
    suspend fun social(proof: SocialProof, remember: Boolean, reactivate: Boolean, password: String?) = signIn(
        "/auth/social",
        JSONObject().put("provider", proof.provider.name.lowercase()).put("idToken", proof.idToken)
            .put("code", proof.code).put("firstName", proof.firstName).put("lastName", proof.lastName)
            .put("android", proof.provider == Provider.Apple)
            .put("remember", remember).put("reactivate", reactivate).put("password", password),
    )

    // Before anyone is logged in, with no answer to read
    suspend fun post(path: String, body: JSONObject) {
        send("POST", path, body.toString())
    }

    // A fresh access token, which lasts an hour. A short wait: opening the app waits on it
    suspend fun refresh(cookie: String): LoginAnswer.LoggedIn = send("POST", "/auth/refresh", cookie = cookie, timeout = 6_000).read { loggedIn(null) }

    // Logs every other device out. This one gets a new token, and a new cookie if it had one
    suspend fun changePassword(current: String, new: String, token: String, cookie: String?): LoginAnswer.LoggedIn {
        val answer = send("POST", "/auth/password", JSONObject().put("current", current).put("new", new).toString(), token, cookie)
        return answer.read { loggedIn(refreshCookie(answer.setCookies)) }
    }

    private fun JSONObject.loggedIn(cookie: String?) = LoginAnswer.LoggedIn(getString("accessToken"), cookie, optBoolean("isAdmin"), optBoolean("twoFactor"))

    suspend fun logout(token: String) {
        send("POST", "/auth/logout", token = token)
    }

    // Ends the session, so its token and cookie stop working. false: no answer, so there may still be one to end
    suspend fun end(token: String, cookie: String?): Boolean = try {
        try {
            logout(token)
        } catch (e: ApiError) {
            if (e.status != 401 || cookie == null) throw e
            logout(refresh(cookie).accessToken) // over an hour old: the cookie gives a fresh one
        }
        true
    } catch (e: ApiError) {
        e.status == 401 // there's none left
    }

    // Everything else, as JSON text
    suspend fun call(method: String, path: String, body: String?, token: String, timeout: Int): String =
        send(method, path, body, token = token, timeout = timeout).text

    private suspend fun signIn(path: String, body: JSONObject): LoginAnswer {
        val answer = send("POST", path, body.toString())
        return answer.read {
            if (isNull("challenge")) loggedIn(refreshCookie(answer.setCookies))
            else LoginAnswer.NeedsCode(getString("challenge"))
        }
    }

    private class Answer(val text: String, val setCookies: List<String>) {
        fun <T> read(what: JSONObject.() -> T): T = try {
            JSONObject(text).what()
        } catch (_: JSONException) {
            throw ApiError(200, null) // it answered, but not with what it should have
        }
    }

    private suspend fun send(
        method: String,
        path: String,
        body: String? = null,
        token: String? = null,
        cookie: String? = null,
        timeout: Int = 20_000,
    ): Answer = withContext(Dispatchers.IO) {
        val call = URL(base + path).openConnection() as HttpURLConnection
        try {
            call.requestMethod = method
            call.connectTimeout = timeout
            call.readTimeout = timeout
            call.setRequestProperty("X-Language", Words.language) // its messages come back in the app's language
            token?.let { call.setRequestProperty("Authorization", "Bearer $it") }
            cookie?.let { call.setRequestProperty("Cookie", "refresh=$it") }
            if (body != null) {
                call.setRequestProperty("Content-Type", "application/json")
                call.doOutput = true
                call.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = call.responseCode
            val text = (if (status < 400) call.inputStream else call.errorStream)?.use { it.readBytes().decodeToString() }.orEmpty()
            if (status !in 200..299) throw ApiError(status, memberMessage(text, call.contentType))
            Answer(text, call.headerFields.filterKeys { it.equals("Set-Cookie", ignoreCase = true) }.values.flatten())
        } catch (_: IOException) {
            throw ApiError(null, null)
        } finally {
            call.disconnect()
        }
    }

    companion object {
        // The API's errors are plain text meant for the member. Anything else isn't a message: the web page
        // Cloudflare answers with when the API is down
        fun memberMessage(text: String, contentType: String?): String? =
            text.takeIf { it.isNotEmpty() && contentType?.startsWith("text/plain") == true }

        // Empty: the API is clearing it
        fun refreshCookie(setCookies: List<String>): String? = setCookies
            .firstOrNull { it.startsWith("refresh=") }
            ?.substringAfter('=')?.substringBefore(';')?.ifEmpty { null }
    }
}
