package com.jetthomas.repnetic

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull

// Cloudflare's robot check, which the API wants with every log in. Cloudflare only makes it for web pages,
// so this one box is a web page, and nothing else in the app is. It stays out of sight unless
// Cloudflare wants a tap
class RobotCheck {
    private var token = ""
    var asking by mutableStateOf(false)
        private set
    private var failed = false // its script didn't load
    var loads by mutableIntStateOf(0) // each one is a new web view
        private set
    private var web: WebView? = null

    // The token to send, or what to tell the member while there's none. It works once, so the next try
    // gets a new one
    fun take(orSay: (Int) -> Unit): String? {
        val taken = token.ifEmpty {
            orSay(if (failed) R.string.no_connection else if (asking) R.string.robot_tick else R.string.robot_checking)
            if (failed) load()
            return null
        }
        token = ""
        asking = false
        web?.evaluateJavascript("turnstile.reset()", null)
        return taken
    }

    // The same, giving Cloudflare a moment to make one first
    suspend fun next(orSay: (Int) -> Unit): String? {
        withTimeoutOrNull(10_000) { while (token.isEmpty() && !asking && !failed) delay(200) }
        return take(orSay)
    }

    private fun load() {
        close()
        failed = false
        loads++
    }

    fun close() {
        web?.destroy()
        web = null
        token = ""
        asking = false
    }

    @SuppressLint("SetJavaScriptEnabled") // the check is a script
    fun open(context: Context, dark: Boolean) = WebView(context).also { view ->
        web = view
        view.setBackgroundColor(Color.TRANSPARENT)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.addJavascriptInterface(Page(view), "check")
        view.webViewClient = object : WebViewClient() {
            // The phone stops web pages to free memory, and the app with them unless this says it's handled
            override fun onRenderProcessGone(gone: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (gone === web) load()
                return true
            }
        }
        val page = page(theme = if (dark) "dark" else "light")
        // The site's address, as Cloudflare checks which site the key is used on
        view.loadDataWithBaseURL("https://repnetic.app/", page, "text/html", "utf-8", null)
    }

    // What the page can call. Not on the main thread, so each hands over to it
    private inner class Page(private val view: WebView) {
        private fun onMain(change: () -> Unit) = view.post { if (view === web) change() }

        @JavascriptInterface fun token(value: String) { onMain { token = value } }
        @JavascriptInterface fun asking() { onMain { asking = true } }
        @JavascriptInterface fun failed() { onMain { failed = true } }
    }

    private companion object {
        fun page(theme: String) = """
            <!doctype html>
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>:root { color-scheme: $theme } body { margin: 0; background: transparent }</style>
            <div id="box"></div>
            <script>
              // Cloudflare's script calls it by name, so it can't be a const
              function ready() {
                turnstile.render('#box', {
                  sitekey: '${BuildConfig.SITE_KEY}',
                  theme: '$theme',
                  size: 'flexible',
                  appearance: 'interaction-only',
                  'before-interactive-callback': () => check.asking(),
                  callback: (token) => check.token(token),
                  'expired-callback': () => check.token(''),
                  'error-callback': () => check.token(''),
                });
              }
            </script>
            <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ready"
              onerror="check.failed()"></script>
        """.trimIndent()
    }
}

@Composable
fun RobotCheckBox(check: RobotCheck, modifier: Modifier = Modifier) {
    DisposableEffect(check) { onDispose { check.close() } }
    val dark = colours.isDark
    // The form is drawn first, as starting a web view holds the screen up for a moment
    var formDrawn by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        withFrameNanos {}
        formDrawn = true
    }
    if (formDrawn) key(check.loads) {
        AndroidView(
            { check.open(it, dark) },
            // Always there, as a page that isn't on screen doesn't run
            if (check.asking) modifier.fillMaxWidth().height(65.dp)
            else modifier.fillMaxWidth().height(1.dp).alpha(0.01f).clearAndSetSemantics {},
        )
    }
}
