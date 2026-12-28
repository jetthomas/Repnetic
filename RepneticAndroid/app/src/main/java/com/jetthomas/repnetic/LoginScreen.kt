package com.jetthomas.repnetic

import android.content.Context
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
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
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.core.net.toUri
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch

private const val SITE = "https://repnetic.app"

private fun Context.openSite() = startActivity(Intent(Intent.ACTION_VIEW, SITE.toUri()))

// The API's message for the member, or the app's own
@Composable
fun ApiError.text() = message ?: stringResource(
    when {
        status == null -> R.string.no_connection
        status >= 500 -> R.string.server_down
        else -> R.string.went_wrong
    },
)

@Composable
fun LoginScreen(session: Session) {
    var email by rememberSaveable { mutableStateOf("") }
    var stay by rememberSaveable { mutableStateOf(true) }
    var challenge by rememberSaveable { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }

    Column(
        Modifier.fillMaxSize().background(colours.page).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier.widthIn(max = 432.dp).fillMaxWidth()
                .background(colours.card, RoundedCornerShape(16.dp))
                .border(1.dp, colours.cardEdge, RoundedCornerShape(16.dp))
                .padding(horizontal = 28.dp, vertical = 40.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val open = challenge
            if (open == null) {
                PasswordForm(session, email, { email = it }, stay, { stay = it }, error, { error = it }) { challenge = it }
            } else {
                CodeForm(session, open, stay) {
                    challenge = null
                    error = it
                }
            }
        }
    }
}

@Composable
private fun ColumnScope.PasswordForm(
    session: Session,
    email: String, onEmail: (String) -> Unit,
    stay: Boolean, onStay: (Boolean) -> Unit,
    error: ApiError?, onError: (ApiError?) -> Unit,
    onChallenge: (String) -> Unit,
) {
    val context = LocalContext.current
    val keyboard = LocalSoftwareKeyboardController.current
    val resources = LocalResources.current
    val check = remember { RobotCheck() }
    val emailFocus = remember { FocusRequester() }
    val passwordFocus = remember { FocusRequester() }
    var password by remember { mutableStateOf("") } // not saveable: Android would write it to disk
    var showPassword by remember { mutableStateOf(false) }
    var tried by remember { mutableStateOf(false) } // a box's error shows once they've tried to send it
    var loading by remember { mutableStateOf(false) }
    // An Apple or Google sign-in to send again: once they've said to reactivate, or typed the password of the
    // account it's being added to
    var waiting by remember { mutableStateOf<SocialProof?>(null) }
    val adding = waiting.takeIf { error?.status != 403 }

    fun send(work: suspend () -> String?) {
        if (loading) return
        loading = true
        onError(null)
        waiting = null
        // The session's scope, so turning the phone doesn't stop it halfway
        session.viewModelScope.launch {
            try {
                work()?.let(onChallenge)
            } catch (e: ApiError) {
                onError(e)
            } finally {
                loading = false
            }
        }
    }

    suspend fun sendProof(proof: SocialProof, reactivate: Boolean = false, password: String? = null): String? = try {
        session.logIn(proof, stay, reactivate, password)
    } catch (e: ApiError) {
        // 403: deactivated. 409: the email has an account, whose password is needed. 401: not that one
        if (e.status == 403 || e.status == 409 || password != null && e.status == 401) waiting = proof
        throw e
    }

    fun logIn() {
        if (loading) return
        tried = true
        if (LoginRules.emailError(email) != null) {
            emailFocus.requestFocus()
            return
        }
        if (password.isEmpty()) {
            passwordFocus.requestFocus()
            return
        }
        keyboard?.hide() // it would cover the answer
        val captcha = check.take(orSay = { onError(ApiError(null, resources.getString(it))) }) ?: return
        send { session.logIn(email, password, stay, captcha) }
    }

    fun add(proof: SocialProof) {
        if (password.isEmpty()) return
        keyboard?.hide()
        send { sendProof(proof, password = password) }
    }

    LaunchedEffect(session.appleProof) {
        val proof = session.appleProof ?: return@LaunchedEffect
        session.appleProof = null
        send { sendProof(proof) }
    }

    Brand()
    Spacer(Modifier.height(8.dp))
    Text(stringResource(R.string.pitch), color = colours.quiet, style = archivo(15), textAlign = TextAlign.Center)
    Spacer(Modifier.height(24.dp))
    PlateDots()
    Spacer(Modifier.height(16.dp))
    Title(stringResource(R.string.log_in))

    Field(
        stringResource(R.string.email), email, onEmail,
        wrong = LoginRules.emailError(email)?.takeIf { tried }?.let { stringResource(it) },
        fill = ContentType.Username, focus = emailFocus, example = stringResource(R.string.email_example),
        keyboard = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, KeyboardType.Email, ImeAction.Next),
        onSend = { passwordFocus.requestFocus() },
    )
    Field(
        stringResource(R.string.password), password, { password = it },
        wrong = if (tried && password.isEmpty()) stringResource(R.string.password_missing) else null,
        fill = ContentType.Password, focus = passwordFocus, hidden = !showPassword,
        keyboard = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, KeyboardType.Password, ImeAction.Go),
        onSend = { adding?.let(::add) ?: logIn() },
    ) {
        IconButton({ showPassword = !showPassword }) {
            Icon(
                painterResource(if (showPassword) R.drawable.eye_off else R.drawable.eye),
                stringResource(if (showPassword) R.string.hide_password else R.string.show_password),
                tint = colours.quiet,
            )
        }
    }
    QuietButton(stringResource(R.string.forgot_password), Modifier.align(Alignment.End), !loading) { context.openSite() }

    Row(
        Modifier.fillMaxWidth().toggleable(stay, role = Role.Checkbox, onValueChange = onStay).heightIn(min = 48.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(
            stay, null,
            colors = CheckboxDefaults.colors(checkedColor = colours.plates[0], checkmarkColor = Color.White, uncheckedColor = colours.quiet),
        )
        Text(stringResource(R.string.stay_logged_in), color = colours.quiet, style = archivo(15, 500))
    }
    Spacer(Modifier.height(16.dp))

    ErrorMessage(error)
    if (adding != null) {
        QuietButton(stringResource(R.string.add_and_log_in, adding.provider.title), enabled = password.isNotEmpty()) { add(adding) }
    } else if (error?.status == 403) { // only ever a deactivated account
        val proof = waiting
        if (proof == null) QuietButton(stringResource(R.string.reactivate)) { context.openSite() }
        else QuietButton(stringResource(R.string.reactivate_here)) { send { sendProof(proof, reactivate = true) } }
    }
    MainButton(stringResource(if (loading) R.string.logging_in else R.string.log_in), !loading, ::logIn)
    if (Provider.ready.isNotEmpty()) SocialButtons(!loading) { provider ->
        keyboard?.hide()
        tried = false
        when (provider) {
            Provider.Apple -> openApplePage(context, session.newAppleState())
            Provider.Google -> send { googleProof(context)?.let { sendProof(it) } }
        }
    }
    Spacer(Modifier.height(8.dp))
    QuietButton(stringResource(R.string.create_account), enabled = !loading) { context.openSite() }
    Spacer(Modifier.height(8.dp))
    LegalLine()
    val box = remember { BringIntoViewRequester() }
    LaunchedEffect(error) { if (error != null && check.asking) box.bringIntoView() }
    RobotCheckBox(check, Modifier.bringIntoViewRequester(box).padding(top = if (check.asking) 24.dp else 0.dp))
}

// onBack gets what went wrong when the 5 minutes to enter a code ran out, or null
@Composable
private fun ColumnScope.CodeForm(session: Session, challenge: String, stay: Boolean, onBack: (ApiError?) -> Unit) {
    val focus = remember { FocusRequester() }
    var code by remember { mutableStateOf("") }
    var recovery by remember { mutableStateOf(false) }
    var tried by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }

    fun send() {
        if (loading) return
        tried = true
        if (LoginRules.codeError(code, recovery) != null) {
            focus.requestFocus()
            return
        }
        loading = true
        error = null
        session.viewModelScope.launch {
            try {
                session.enterCode(code, challenge, stay)
            } catch (e: ApiError) {
                if (e.status == 401) onBack(e) else error = e
            } finally {
                loading = false
            }
        }
    }

    BackHandler { onBack(null) }
    LaunchedEffect(Unit) { focus.requestFocus() }
    Title(stringResource(R.string.enter_your_code))
    Field(
        stringResource(if (recovery) R.string.recovery_code else R.string.code), code,
        {
            code = LoginRules.cleanCode(it, recovery)
            error = null
        },
        wrong = LoginRules.codeError(code, recovery)?.takeIf { tried }?.let { stringResource(it) },
        fill = if (recovery) null else ContentType.SmsOtpCode, focus = focus,
        style = archivo(20).copy(textAlign = TextAlign.Center, letterSpacing = 0.3.em),
        keyboard = KeyboardOptions(
            KeyboardCapitalization.Characters, autoCorrectEnabled = false,
            if (recovery) KeyboardType.Ascii else KeyboardType.Number, ImeAction.Go,
        ),
        onSend = ::send,
    )
    QuietButton(stringResource(if (recovery) R.string.use_app_code else R.string.use_recovery_code), Modifier.align(Alignment.End), !loading) {
        recovery = !recovery
        code = ""
        tried = false
        error = null
    }
    Spacer(Modifier.height(16.dp))
    ErrorMessage(error)
    MainButton(stringResource(if (loading) R.string.checking else R.string.enter_code), !loading, ::send)
    Spacer(Modifier.height(8.dp))
    QuietButton(stringResource(R.string.back), enabled = !loading) { onBack(null) }
}

// A box with its label over it, and what's wrong with it under it. end: a button inside it
@Composable
private fun Field(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    wrong: String?,
    fill: ContentType?,
    focus: FocusRequester,
    keyboard: KeyboardOptions,
    onSend: () -> Unit,
    example: String = "",
    hidden: Boolean = false,
    style: TextStyle = archivo(16),
    end: @Composable () -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    val edge = if (wrong != null) colours.wrong else if (focused) colours.ink else colours.fieldEdge
    val shape = RoundedCornerShape(8.dp)
    Column(Modifier.fillMaxWidth().padding(bottom = 16.dp), Arrangement.spacedBy(8.dp)) {
        Text(label, Modifier.semantics { hideFromAccessibility() }, colours.quiet, style = archivo(14, 500))
        BasicTextField(
            value, onChange,
            Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged { focused = it.isFocused }.semantics {
                contentDescription = label
                if (fill != null) contentType = fill
                if (wrong != null) error(wrong)
            },
            textStyle = style.copy(color = colours.ink),
            cursorBrush = SolidColor(colours.ink),
            singleLine = true,
            keyboardOptions = keyboard,
            keyboardActions = KeyboardActions { onSend() },
            visualTransformation = if (hidden) PasswordVisualTransformation() else VisualTransformation.None,
        ) { input ->
            Row(
                Modifier.heightIn(min = 48.dp).background(colours.inset, shape).border(if (focused) 2.dp else 1.dp, edge, shape),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // The text fills the box, so a code can sit in its middle
                Box(Modifier.weight(1f).padding(horizontal = 16.dp), propagateMinConstraints = true) {
                    if (value.isEmpty()) Text(example, color = colours.quiet, overflow = TextOverflow.Ellipsis, maxLines = 1, style = style)
                    input()
                }
                end()
            }
        }
        if (wrong != null) Text(wrong, Modifier.padding(horizontal = 4.dp), colours.wrong, style = archivo(13))
    }
}

// "Continue with Apple" and "Continue with Google", for the ones that are set up
@Composable
private fun SocialButtons(enabled: Boolean, onPick: (Provider) -> Unit) = Column(
    Modifier.fillMaxWidth().padding(top = 16.dp),
    Arrangement.spacedBy(8.dp),
) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        HorizontalDivider(Modifier.weight(1f), color = colours.fieldEdge)
        Text(stringResource(R.string.or), color = colours.quiet, style = archivo(14))
        HorizontalDivider(Modifier.weight(1f), color = colours.fieldEdge)
    }
    Provider.ready.forEach { provider ->
        // Apple asks for its solid button; Google's is an outline
        val google = provider == Provider.Google
        MainButton(stringResource(R.string.continue_with, provider.title), enabled, { onPick(provider) }, outline = google) {
            Icon(
                painterResource(if (google) R.drawable.google else R.drawable.apple), null, Modifier.padding(end = 8.dp),
                tint = if (google) Color.Unspecified else LocalContentColor.current,
            )
        }
    }
}

@Composable
private fun Title(text: String) = Text(
    text,
    Modifier.padding(bottom = 24.dp).semantics { heading() },
    colours.ink,
    textAlign = TextAlign.Center,
    style = archivo(38, 700, 75f),
)

@Composable
fun ErrorMessage(error: ApiError?) {
    if (error == null) return
    val seen = remember { BringIntoViewRequester() }
    LaunchedEffect(error) { seen.bringIntoView() }
    Text(
        error.text(),
        Modifier.bringIntoViewRequester(seen).padding(bottom = 16.dp).semantics { liveRegion = LiveRegionMode.Polite },
        colours.wrong,
        textAlign = TextAlign.Center,
        style = archivo(14),
    )
}

// The four plate colours over the form's title
@Composable
private fun PlateDots() = Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
    colours.plates.forEachIndexed { i, plate -> Box(Modifier.size((28 - 4 * i).dp).clip(CircleShape).background(plate)) }
}

// "By continuing, you agree to..." with its links, which strings.xml marks so a translation can move them
@Composable
private fun LegalLine() {
    val words = LocalResources.current.getText(R.string.agree) as android.text.Spanned
    val linkStyle = TextLinkStyles(SpanStyle(colours.ink))
    val line = buildAnnotatedString {
        var at = 0
        words.getSpans(0, words.length, android.text.Annotation::class.java).sortedBy(words::getSpanStart).forEach {
            append(words.substring(at, words.getSpanStart(it)))
            at = words.getSpanEnd(it)
            withLink(LinkAnnotation.Url("$SITE/${it.value}", linkStyle)) { append(words.substring(words.getSpanStart(it), at)) }
        }
        append(words.substring(at))
    }
    Text(line, color = colours.quiet, style = archivo(13), textAlign = TextAlign.Center)
}
