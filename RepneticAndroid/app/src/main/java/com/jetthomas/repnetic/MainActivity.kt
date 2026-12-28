package com.jetthomas.repnetic

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val session: Session by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            RepneticTheme {
                when (val phase = session.phase) {
                    Session.Phase.Opening -> Centred { Brand() }
                    is Session.Phase.NoAnswer -> Centred {
                        Brand()
                        Text(phase.error.text(), color = colours.ink, style = archivo(16), textAlign = TextAlign.Center)
                        MainButton(stringResource(R.string.try_again), true, session::open)
                    }
                    Session.Phase.LoggedOut -> LoginScreen(session)
                    Session.Phase.LoggedIn -> HomeScreen(session)
                }
            }
        }
    }

    // From AppleReturn
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.let(session::appleAnswered)
    }
}

@Composable
private fun Centred(content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().background(colours.page).safeDrawingPadding(),
    Arrangement.Center,
    Alignment.CenterHorizontally,
) {
    Column(
        Modifier.widthIn(max = 432.dp).padding(28.dp),
        Arrangement.spacedBy(24.dp),
        Alignment.CenterHorizontally,
        content,
    )
}

// shortcut: holds the place of the real Home screen, replace it when that's built
@Composable
private fun HomeScreen(session: Session) {
    var error by remember { mutableStateOf<ApiError?>(null) }
    var loading by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { session.loadName() }
    Centred {
        Brand()
        Text(
            if (session.firstName.isEmpty()) stringResource(R.string.logged_in) else stringResource(R.string.logged_in_as, session.firstName),
            Modifier.semantics { heading() },
            colours.ink,
            textAlign = TextAlign.Center,
            style = archivo(32, 700, 75f),
        )
        Text(stringResource(R.string.coming_soon), color = colours.quiet, style = archivo(15), textAlign = TextAlign.Center)
        ErrorMessage(error)
        MainButton(stringResource(if (loading) R.string.logging_out else R.string.log_out), !loading, {
            loading = true
            error = null
            session.viewModelScope.launch {
                try {
                    session.logOut()
                } catch (e: ApiError) {
                    error = e
                } finally {
                    loading = false
                }
            }
        })
    }
}
