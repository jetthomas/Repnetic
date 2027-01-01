package com.jetthomas.repnetic

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.fromHtml
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

// The privacy policy and the terms, copied from the website by gym-web/src/appPolicy.test.jsx
@Serializable
class Policy(val version: String, val blocks: List<Block>) {
    @Serializable
    class Block(val kind: String, val text: String)

    // Dates as YYYY-MM-DD, so they compare as text. Not "different": a member who accepted a newer one on
    // the website mustn't be asked for this older one
    fun isDue(accepted: String?): Boolean = accepted.orEmpty() < version

    companion object {
        fun read(context: Context, page: Int = R.raw.privacy): Policy =
            json.decodeFromString(context.resources.openRawResource(page).use { it.readBytes().decodeToString() })
    }
}

// Before the app opens: the policy, read to its end and accepted
@Composable
fun PrivacyGate(session: Session, policy: Policy, changed: Boolean) {
    val scroll = rememberScrollState()
    var readToEnd by rememberSaveable { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    if (scroll.value >= scroll.maxValue - 40) LaunchedEffect(Unit) { readToEnd = true }

    Column(Modifier.fillMaxSize().background(colours.page).safeDrawingPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.weight(1f).verticalScroll(scroll).padding(16.dp).widthIn(max = 720.dp)) {
            Heading(stringResource(if (changed) R.string.privacy_changed else R.string.privacy_title), 32)
            Text(stringResource(R.string.privacy_read), Modifier.padding(top = 8.dp, bottom = 24.dp), colours.quiet, style = archivo(15))
            PolicyText(policy, Modifier.panel().padding(20.dp))
        }
        HorizontalDivider(color = colours.cardEdge)
        Column(
            Modifier.widthIn(max = 432.dp).padding(start = 16.dp, end = 16.dp, top = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            ErrorMessage(error)
            val text = if (saving) R.string.saving else if (readToEnd) R.string.privacy_accept else R.string.privacy_scroll
            MainButton(stringResource(text), readToEnd && !saving, {
                saving = true
                error = null
                session.viewModelScope.launch {
                    try {
                        session.acceptPrivacy(policy.version)
                    } catch (e: ApiError) {
                        error = e
                    } finally {
                        saving = false
                    }
                }
            })
            LogOutButton(session) { error = it }
        }
    }
}

// The text of one of them
@Composable
fun PolicyText(policy: Policy, modifier: Modifier = Modifier) = Column(modifier, Arrangement.spacedBy(12.dp)) {
    val updated = DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(LocalLocale.current.platformLocale).format(LocalDate.parse(policy.version))
    Text(stringResource(R.string.privacy_updated, updated), color = colours.quiet, style = archivo(13))
    policy.blocks.forEach { Block(it) }
}

@Composable
private fun Block(block: Policy.Block) {
    val text = AnnotatedString.fromHtml(block.text, TextLinkStyles(SpanStyle(colours.ink, textDecoration = TextDecoration.Underline)))
    when (block.kind) {
        "h2" -> Text(text, Modifier.padding(top = 12.dp).semantics { heading() }, colours.ink, style = archivo(20, 700, 75f))
        "li" -> Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.padding(top = 8.dp).size(5.dp).background(colours.quiet, CircleShape))
            Text(text, color = colours.ink, style = archivo(15))
        }
        else -> Text(text, color = colours.ink, style = archivo(15))
    }
}

// page: R.raw.privacy or R.raw.terms
@Composable
fun PolicySheet(page: Int, onClose: () -> Unit) {
    val context = LocalContext.current
    FormSheet(onClose, false, foot = { close -> MainButton(stringResource(R.string.done), true, { close {} }, outline = true) }) {
        SheetTitle(stringResource(if (page == R.raw.privacy) R.string.privacy_policy else R.string.terms))
        PolicyText(remember(page) { Policy.read(context, page) })
    }
}

// A date of birth in three boxes, which move on to the next as each fills up. optional: left blank is fine.
// tried: the form was sent, so say what's wrong at once
@Composable
fun BirthDateField(
    typed: BirthDate, hint: String?, optional: Boolean = false, tried: Boolean = false, first: FocusRequester = remember { FocusRequester() },
    onChange: (BirthDate) -> Unit,
) {
    var settled by remember { mutableStateOf(false) } // they've stopped typing the year, the last box, so an error can show
    val focus = remember(first) { listOf(first, FocusRequester(), FocusRequester()) }
    val blank = optional && typed == BirthDate()
    val error = if (blank) null else typed.error()
    val wrong = error?.takeIf { tried || settled }
    LaunchedEffect(typed.year) {
        settled = false
        if (typed.year.isNotEmpty()) {
            delay(1000)
            settled = true
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.birth_date), Modifier.weight(1f), colours.quiet, style = archivo(14, 500))
            Box(Modifier.alpha(if (blank) 0f else 1f)) { FieldMark(error == null, wrong != null) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            @Composable
            fun box(value: String, i: Int, label: Int, example: Int, length: Int, put: (String) -> BirthDate) = TextBox(
                value, stringResource(label), { it.filter { c -> c in '0'..'9' }.take(length) },
                {
                    onChange(put(it))
                    if (it.length == length && i < 2) focus[i + 1].requestFocus() // on to the next once it's full
                },
                Modifier.weight(1f).focusRequester(focus[i]), stringResource(example), archivo(16).copy(textAlign = TextAlign.Center),
                KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = if (i < 2) ImeAction.Next else ImeAction.Done),
                wrong = wrong != null,
            )
            box(typed.day, 0, R.string.day, R.string.day_example, 2) { typed.copy(day = it) }
            box(typed.month, 1, R.string.month, R.string.month_example, 2) { typed.copy(month = it) }
            box(typed.year, 2, R.string.year, R.string.year_example, 4) { typed.copy(year = it) }
        }
        if (wrong != null) WrongText(stringResource(wrong))
        if (hint != null) Text(hint, color = colours.quiet, style = archivo(13))
    }
}

// Before the app opens, once, for a member who never gave their date of birth: Apple and Google don't share it
@Composable
fun AgeGate(session: Session) {
    var typed by remember { mutableStateOf(BirthDate()) }
    var tried by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<ApiError?>(null) }
    val focus = remember { FocusRequester() }
    val keys = LocalFocusManager.current

    Column(
        Modifier.fillMaxSize().background(colours.page).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        Arrangement.Center, Alignment.CenterHorizontally,
    ) {
        Column(Modifier.widthIn(max = 432.dp).panel().padding(horizontal = 28.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            PlateDots()
            Heading(stringResource(R.string.one_more_thing), 38, Modifier.padding(top = 16.dp), TextAlign.Center)
            Text(
                session.account?.firstName?.let { stringResource(R.string.when_born_name, it) } ?: stringResource(R.string.when_born),
                Modifier.padding(top = 8.dp, bottom = 24.dp), colours.quiet, textAlign = TextAlign.Center, style = archivo(15),
            )
            Box(Modifier.padding(bottom = 24.dp)) {
                BirthDateField(typed, stringResource(R.string.birth_date_why), first = focus, tried = tried) { typed = it }
            }
            ErrorMessage(failed)
            MainButton(stringResource(if (saving) R.string.saving else R.string.carry_on), !saving, {
                tried = true
                failed = null
                if (typed.error() != null) focus.requestFocus() else {
                    keys.clearFocus()
                    saving = true
                    session.viewModelScope.launch {
                        try {
                            session.saveBirthDate("${typed.date}")
                        } catch (e: ApiError) {
                            failed = e
                        } finally {
                            saving = false
                        }
                    }
                }
            })
            LogOutButton(session, Modifier.padding(top = 8.dp)) { failed = it }
        }
    }
}

@Composable
fun Heading(text: String, size: Int, modifier: Modifier = Modifier, align: TextAlign = TextAlign.Start, weight: Int = 700, width: Float = 75f) =
    Text(text, modifier.semantics { heading() }, colours.ink, textAlign = align, style = archivo(size, weight, width))

@Composable
fun LogOutButton(session: Session, modifier: Modifier = Modifier, main: Boolean = false, onError: (ApiError?) -> Unit) {
    var loading by remember { mutableStateOf(false) }
    val text = stringResource(if (loading) R.string.logging_out else R.string.log_out)
    fun logOut() {
        loading = true
        onError(null)
        session.viewModelScope.launch {
            try {
                session.logOut()
            } catch (e: ApiError) {
                onError(e)
            } finally {
                loading = false
            }
        }
    }
    if (main) MainButton(text, !loading, ::logOut, outline = true) else QuietButton(text, modifier, !loading, onClick = ::logOut)
}
