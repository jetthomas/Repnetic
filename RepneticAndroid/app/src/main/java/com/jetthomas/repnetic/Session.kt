package com.jetthomas.repnetic

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import java.util.Base64
import java.util.UUID
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import org.json.JSONException
import org.json.JSONObject

@Serializable
data class Account(
    val plus: Boolean = false, val firstName: String? = null, val email: String, val ageChecked: Boolean,
    val privacyAccepted: String? = null, // the date of the policy they last accepted
    val lastName: String? = null,
    val membershipStatus: String? = null, // Stripe's word for it
    val membershipEndsAt: String? = null,
    val avatar: String? = null, // a square JPEG, as base64
    val hasPassword: Boolean = true, // false: joined with Apple or Google and never set one
    val logins: List<String> = emptyList(), // "apple", "google"
    val marketing: Boolean? = null,
    val language: String? = null, // "de". null: none picked yet
    val isCoach: Boolean = false, // a PT
    val hasPt: Boolean = false,
    val pastPt: Boolean = false, // messages are left with one they had
) {
    val name get() = listOfNotNull(firstName, lastName).filter { it.isNotEmpty() }.joinToString(" ")

    // Without a password, they confirm it's them with the sign-in they have: one this phone offers, if it can
    val confirmWith get() = Provider.entries.filter { it.name.lowercase() in logins }.let { linked -> linked.find { it in Provider.ready } ?: linked.firstOrNull() }
}

@Serializable
private data class KeptAccount(val userId: String, val account: Account)

// The member's id, in the middle part of the access token: base64url JSON
fun userIdIn(token: String): String? = try {
    token.split('.').getOrNull(1)?.let { JSONObject(Base64.getUrlDecoder().decode(it).decodeToString()).getString("sub") }
} catch (_: IllegalArgumentException) {
    null
} catch (_: JSONException) {
    null
}

// Who's logged in. The access token is only ever in memory; the 30-day one is encrypted on the phone
class Session(app: Application, private val kept: SavedStateHandle) : AndroidViewModel(app) {
    sealed interface Phase {
        data object Opening : Phase
        data class NoAnswer(val error: ApiError) : Phase
        data object LoggedOut : Phase
        data object LoggedIn : Phase
    }

    var phase by mutableStateOf<Phase>(Phase.Opening)
        private set
    var account by mutableStateOf<Account?>(null) // null until it has loaded for the first time
        private set
    var accountError by mutableStateOf<ApiError?>(null)
        private set
    var workouts by mutableStateOf<Workouts?>(null)
        private set
    var stats by mutableStateOf<Stats?>(null)
        private set
    var calories by mutableStateOf<Calories?>(null)
        private set
    var coaching by mutableStateOf<Coaching?>(null)
        private set
    val settings = Settings(app)
    var appleProof by mutableStateOf<SocialProof?>(null) // until LoginScreen sends it
    var isAdmin by mutableStateOf(false)
        private set
    var twoFactor by mutableStateOf(false)
        private set
    var notice by mutableStateOf<Int?>(null) // what just happened to the account, said on the log in screen
    var tapped by mutableStateOf<Alerts.Kind?>(null) // the alert that opened the app, if not gone to yet
    private var photoIsNew = false // loaded since the app opened, so it isn't downloaded again each time
    val exporting = Exporting(viewModelScope, app, ::wholeLog)
    private var token = ""
    var userId by mutableStateOf("")
        private set
    private val files = Kept(app.filesDir)
    private val api = Api()
    private val saved = SavedLogin(app)
    private val owed = SavedLogin(app, "owed") // logged out of with no signal: kept only to tell the server, never to log in
    private var ending: Job? = null // telling it

    init {
        open()
    }

    // Opens the app as whoever stayed logged in
    fun open() {
        phase = Phase.Opening
        viewModelScope.launch {
            val cookie = saved.read()
            phase = if (cookie == null) Phase.LoggedOut else try {
                logIn(api.refresh(cookie))
                Phase.LoggedIn
            } catch (e: ApiError) {
                if (e.status == 401) {
                    saved.save(null)
                    Phase.LoggedOut
                } else {
                    // No signal, or the server is down: they're still logged in, and a workout goes on without it
                    val known = files.read<KeptAccount>("account")
                    if (known == null) Phase.NoAnswer(e) else {
                        become(known.userId)
                        Phase.LoggedIn
                    }
                }
            }
        }
    }

    // Returns the challenge to answer with a code when two-factor is on
    suspend fun logIn(email: String, password: String, remember: Boolean, captcha: String): String? =
        finish(api.login(email, password, remember, captcha))

    // The same, with Apple or Google in place of the password
    suspend fun logIn(proof: SocialProof, remember: Boolean, reactivate: Boolean, password: String?): String? =
        finish(api.social(proof, remember, reactivate, password))

    // The API answers the same for an email that already has an account: only the email it sends differs
    suspend fun signUp(member: NewMember, email: String, captcha: String) = api.post("/auth/register", member.sent(email, captcha))

    suspend fun forgotPassword(email: String, captcha: String) = api.post("/auth/forgot", JSONObject().put("email", email).put("captcha", captcha))

    suspend fun reactivate(email: String, password: String, captcha: String) =
        api.post("/auth/reactivate", JSONObject().put("email", email).put("password", password).put("captcha", captcha))

    // What Apple's answer must carry, kept as Android can close the app while its page is up
    fun newAppleState(): String = UUID.randomUUID().toString().also { kept["appleState"] = it }

    fun appleAnswered(answer: Uri) {
        appleProof = appleProof(kept.remove<String>("appleState"), answer::getQueryParameter)
    }

    suspend fun enterCode(code: String, challenge: String, remember: Boolean) {
        finish(api.verify(challenge, code, remember))
    }

    // The API logs the member out on every device, as the website does. This phone is logged out at once, and the
    // server hears it now or, with no signal, later
    fun logOut() {
        val last = token
        viewModelScope.launch {
            saved.read()?.let { owed.save(it) }
            forget()
            endOwed(last)
        }
    }

    // On each return to the app too
    fun endOwed(token: String = "") {
        ending?.cancel()
        ending = viewModelScope.launch {
            val cookie = owed.read()
            if (cookie == null && token.isEmpty()) return@launch
            if (api.end(token, cookie)) owed.save(null)
        }
    }

    // On opening, and on each return to the app
    fun refresh() {
        workouts?.sync?.fetch()
        workouts?.send()
        calories?.send()
        accountError = null
        val who = userId
        viewModelScope.launch {
            try {
                val had = photoIsNew
                val now = readAnswer<Account>(call("GET", if (had) "/account?photo=false" else "/account"))
                if (userId != who) return@launch // logged out meanwhile: it isn't the next member's
                keep(if (had || photoIsNew) now.copy(avatar = account?.avatar) else now) // one picked meanwhile is newer
                photoIsNew = true
            } catch (e: ApiError) {
                if (userId == who) accountError = e // only shown while there's no account to show
            }
        }
    }

    suspend fun saveBirthDate(date: String) {
        call("PUT", "/account/birth-date", JSONObject().put("birthDate", date).toString())
        change { it.copy(ageChecked = true) }
    }

    suspend fun acceptPrivacy(version: String) {
        call("PUT", "/account/privacy", JSONObject().put("version", version).toString())
        change { it.copy(privacyAccepted = version) }
    }

    // Changing the account

    private suspend fun change(edit: (Account) -> Account) {
        account?.let { keep(edit(it)) }
    }

    // A square JPEG, as base64. null takes it off
    suspend fun savePhoto(image: String?) {
        if (image == null) call("DELETE", "/account/avatar") else call("PUT", "/account/avatar", JSONObject().put("image", image).toString())
        photoIsNew = true
        change { it.copy(avatar = image) }
    }

    suspend fun saveName(first: String, last: String) {
        call("PUT", "/account/name", JSONObject().put("firstName", first).put("lastName", last).toString())
        change { it.copy(firstName = first, lastName = last) }
    }

    // Shown at once, and back if it can't be saved
    suspend fun saveMarketing(on: Boolean) {
        change { it.copy(marketing = on) }
        try {
            call("PUT", "/account/marketing", JSONObject().put("on", on).toString())
        } catch (e: ApiError) {
            change { it.copy(marketing = !on) }
            throw e
        }
    }

    suspend fun saveLanguage(code: String) {
        call("PUT", "/account/language", JSONObject().put("language", code).toString())
        change { it.copy(language = code) }
    }

    suspend fun changeEmail(to: String, proof: JSONObject) {
        call("POST", "/account/email", proof.put("email", to).toString())
    }

    suspend fun changePassword(current: String, new: String) {
        val answer = authorized { api.changePassword(current, new, it, saved.read()) }
        logIn(answer)
        if (answer.cookie != null) saved.save(answer.cookie)
    }

    // The key to add to an authenticator app
    suspend fun startTwoFactor(password: String): String = reading { JSONObject(call("POST", "/auth/2fa/setup", JSONObject().put("password", password).toString())).getString("secret") }

    // The recovery codes, which are never shown again. It logs the member out everywhere, so the saved log in is over too:
    // the new token lasts until they've kept the codes, and `end`
    suspend fun confirmTwoFactor(code: String): List<String> = reading {
        val done = JSONObject(call("POST", "/auth/2fa/confirm", JSONObject().put("code", code).toString()))
        token = done.getString("accessToken")
        saved.save(null)
        done.getJSONArray("codes").let { codes -> List(codes.length(), codes::getString) }
    }

    suspend fun turnOffTwoFactor(password: String, code: String) {
        call("POST", "/auth/2fa/disable", JSONObject().put("password", password).put("code", code).toString())
        end(R.string.two_factor_is_off)
    }

    // forGood: deletes it and everything in it, on this phone too. Else it's only switched off
    suspend fun close(proof: JSONObject, forGood: Boolean) {
        call("DELETE", if (forGood) "/auth/erase" else "/auth/delete", proof.toString())
        val id = userId
        end(if (forGood) R.string.account_deleted else R.string.account_deactivated)
        if (forGood) {
            files.removeAll(id)
            settings.forget(id)
        }
    }

    // Already logged out on the server: back to the log in screen, which says why
    suspend fun end(why: Int) {
        forget()
        notice = why
    }

    // Everything logged
    suspend fun wholeLog(onPage: (done: Int, pages: Int) -> Unit = { _, _ -> }): WholeLog {
        var all = readAnswer<WholeLog>(call("GET", "/me/export?page=0&count=true"))
        var page = 1
        onPage(1, all.pages ?: 1)
        while (all.more) {
            all = all.after(readAnswer<WholeLog>(call("GET", "/me/export?page=$page")))
            onPage(++page, all.pages ?: 1)
        }
        return all
    }

    suspend fun support(message: String) {
        call("POST", "/account/support", JSONObject().put("message", message).toString())
    }

    suspend fun upcoming(): List<ComingUp> = readAnswer(call("GET", "/upcoming"))

    // For the import: a body to somewhere
    suspend fun send(method: String, path: String, body: String) {
        call(method, path, body)
    }

    private inline fun <T> reading(work: () -> T): T = try {
        work()
    } catch (_: JSONException) {
        throw ApiError(200, null)
    }

    private suspend fun call(method: String, path: String, body: String? = null, timeout: Int = 20_000): String =
        authorized { api.call(method, path, body, it, timeout) }

    private suspend fun keep(now: Account) {
        account = now
        // Only for someone who stays logged in: nobody else can open the app without signal
        if (saved.read() != null) files.write("account", KeptAccount(userId, now))
    }

    private fun logIn(answer: LoginAnswer.LoggedIn) {
        token = answer.accessToken
        become(userIdIn(answer.accessToken) ?: throw ApiError(200, null))
        isAdmin = answer.isAdmin
        twoFactor = answer.twoFactor
        notice = null
        settings.isKnown = true
    }

    private fun become(id: String) {
        if (id == userId) return
        userId = id
        photoIsNew = false
        account = files.read<KeptAccount>("account")?.takeIf { it.userId == id }?.account
        val call: suspend (String, String, String?, Int) -> String = { method, path, body, timeout ->
            if (userId != id) throw ApiError(401, null) // someone else has logged in
            call(method, path, body, timeout)
        }
        workouts = Workouts(viewModelScope, files, id, settings, { text, args -> Words.context(getApplication()).getString(text, *args) }, call).also { it.onRest = { ends -> Alerts.rest(getApplication(), settings, ends) } }
        calories = Calories(viewModelScope, files, id, call)
        stats = Stats(call)
        coaching = Coaching(viewModelScope, call) { hasPt, pastPt ->
            viewModelScope.launch { change { it.copy(hasPt = hasPt, pastPt = pastPt ?: it.pastPt) } }
        }
    }

    // The token lasts an hour. A 401 comes before the API does anything, so sending it again is safe
    private suspend fun <T> authorized(call: suspend (String) -> T): T {
        val who = userId
        try {
            return call(token)
        } catch (e: ApiError) {
            if (e.status != 401) throw e
            try {
                val fresh = api.refresh(saved.read() ?: throw e)
                if (userId != who) throw e // logged out meanwhile: never send this as someone else
                logIn(fresh)
            } catch (refused: ApiError) {
                if (refused.status == 401 && userId == who) forget()
                throw refused
            }
            return call(token)
        }
    }

    private suspend fun finish(answer: LoginAnswer): String? = when (answer) {
        is LoginAnswer.NeedsCode -> answer.challenge
        is LoginAnswer.LoggedIn -> {
            // A log out still owed would end this new session too
            ending?.cancel()
            owed.save(null)
            saved.save(answer.cookie)
            logIn(answer)
            phase = Phase.LoggedIn
            null
        }
    }

    private suspend fun forget() {
        settings.isLoggedIn = false
        Alerts.forget(getApplication())
        exporting.forget()
        saved.save(null)
        files.remove("account")
        token = ""
        userId = ""
        account = null
        accountError = null
        workouts = null
        calories = null
        stats = null
        coaching = null
        appleProof = null
        phase = Phase.LoggedOut
    }
}
