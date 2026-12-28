package com.jetthomas.repnetic

import android.app.Application
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import java.util.UUID
import kotlinx.coroutines.launch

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
    var firstName by mutableStateOf("")
        private set
    var appleProof by mutableStateOf<SocialProof?>(null) // until LoginScreen sends it
    private var token = ""
    private val api = Api()
    private val saved = SavedLogin(app)

    init {
        open()
    }

    // Opens the app as whoever stayed logged in
    fun open() {
        phase = Phase.Opening
        viewModelScope.launch {
            val cookie = saved.read()
            phase = if (cookie == null) Phase.LoggedOut else try {
                token = api.refresh(cookie)
                Phase.LoggedIn
            } catch (e: ApiError) {
                if (e.status == 401) {
                    saved.save(null)
                    Phase.LoggedOut
                } else {
                    Phase.NoAnswer(e) // no signal, or the server is down: they're still logged in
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

    // What Apple's answer must carry, kept as Android can close the app while its page is up
    fun newAppleState(): String = UUID.randomUUID().toString().also { kept["appleState"] = it }

    fun appleAnswered(answer: Uri) {
        appleProof = appleProof(kept.remove<String>("appleState"), answer::getQueryParameter)
    }

    suspend fun enterCode(code: String, challenge: String, remember: Boolean) {
        finish(api.verify(challenge, code, remember))
    }

    // The API logs the member out on every device, as the website does
    suspend fun logOut() {
        authorized { api.logout(it) }
        forget()
    }

    suspend fun loadName() {
        try {
            firstName = authorized { api.firstName(it) }
        } catch (_: ApiError) {
            // The greeting does without it
        }
    }

    // The token lasts an hour. A 401 comes before the API does anything, so sending it again is safe
    private suspend fun <T> authorized(call: suspend (String) -> T): T {
        try {
            return call(token)
        } catch (e: ApiError) {
            if (e.status != 401) throw e
            try {
                token = api.refresh(saved.read() ?: throw e)
            } catch (refused: ApiError) {
                if (refused.status == 401) forget()
                throw refused
            }
            return call(token)
        }
    }

    private suspend fun finish(answer: LoginAnswer): String? = when (answer) {
        is LoginAnswer.NeedsCode -> answer.challenge
        is LoginAnswer.LoggedIn -> {
            saved.save(answer.cookie)
            token = answer.accessToken
            phase = Phase.LoggedIn
            null
        }
    }

    private suspend fun forget() {
        saved.save(null)
        token = ""
        firstName = ""
        appleProof = null
        phase = Phase.LoggedOut
    }
}
