package com.jetthomas.repnetic

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import java.util.UUID
import org.json.JSONException
import org.json.JSONObject

// Sign in with Apple or Google. Each gives a proof of who they are, which the API checks and answers like a
// password log in (gym-api/src/social.rs)
enum class Provider(val title: String, private val id: String) {
    Apple("Apple", BuildConfig.APPLE_WEB_ID),
    Google("Google", BuildConfig.GOOGLE_WEB_CLIENT_ID);

    companion object {
        // The ones that are set up (app/build.gradle.kts), Apple's first
        val ready = entries.filter { it.id.isNotEmpty() }
    }
}

// Apple only: a one-time code, and the name, which it gives the first time only
class SocialProof(
    val provider: Provider, val idToken: String,
    val code: String? = null, val firstName: String? = null, val lastName: String? = null,
)

// Google's own sheet. null: they closed it
suspend fun googleProof(activity: Context): SocialProof? {
    val option = GetSignInWithGoogleOption.Builder(BuildConfig.GOOGLE_WEB_CLIENT_ID)
        .setNonce(UUID.randomUUID().toString()) // so the token is a new one: the API refuses any over 10 minutes old
        .build()
    return try {
        val answer = CredentialManager.create(activity).getCredential(activity, GetCredentialRequest(listOf(option)))
        SocialProof(Provider.Google, GoogleIdTokenCredential.createFrom(answer.credential.data).idToken)
    } catch (_: GetCredentialCancellationException) {
        null
    } catch (_: GetCredentialException) {
        throw socialFailed(activity, Provider.Google)
    } catch (_: GoogleIdTokenParsingException) {
        throw socialFailed(activity, Provider.Google)
    }
}

private fun socialFailed(context: Context, provider: Provider) =
    ApiError(null, context.getString(R.string.social_failed, provider.title))

// Apple has no sheet on Android, only a web page. It posts its answer to the API, which hands it to AppleReturn.
// state: comes back with the answer, to tell it from one this app never asked for
fun openApplePage(context: Context, state: String) {
    val page = "https://appleid.apple.com/auth/authorize".toUri().buildUpon()
        .appendQueryParameter("client_id", BuildConfig.APPLE_WEB_ID)
        .appendQueryParameter("redirect_uri", BuildConfig.API + "/auth/apple/android")
        .appendQueryParameter("response_type", "code id_token")
        .appendQueryParameter("response_mode", "form_post")
        .appendQueryParameter("scope", "name email")
        .appendQueryParameter("state", state)
        .build()
    CustomTabsIntent.Builder().build().launchUrl(context, page)
}

// Apple's answer, read by name. null: they pressed Cancel, or it isn't the answer to `state`
fun appleProof(state: String?, answer: (String) -> String?): SocialProof? {
    if (state == null || answer("state") != state) return null
    val name = try {
        answer("user")?.let { JSONObject(it).optJSONObject("name") }
    } catch (_: JSONException) {
        null // the account does without a name
    }
    return SocialProof(
        Provider.Apple, answer("id_token") ?: return null, answer("code"),
        name?.optString("firstName"), name?.optString("lastName"),
    )
}

// Where the API sends Apple's answer. Going back to MainActivity from here closes Apple's page over it
class AppleReturn : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startActivity(
            Intent(this, MainActivity::class.java).setData(intent.data)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        )
        finish()
    }
}
