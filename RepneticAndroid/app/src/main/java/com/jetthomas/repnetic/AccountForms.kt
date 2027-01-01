package com.jetthomas.repnetic

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import java.io.File
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

// The password rule, as the website's (NewPasswordField.jsx). The API also refuses ones that are easy to guess
object NewPassword {
    fun length(text: String) = text.codePointCount(0, text.length) // an emoji is one
    fun isLong(text: String) = length(text) >= 10
    fun hasSymbol(text: String) = text.any { it !in 'a'..'z' && it !in 'A'..'Z' && it !in '0'..'9' }
    fun error(text: String): Int? = when {
        text.isEmpty() -> R.string.new_password_missing
        length(text) > 128 -> R.string.password_too_long
        !isLong(text) -> R.string.password_short
        !hasSymbol(text) -> R.string.password_no_symbol
        else -> null
    }
}

// A password, which the eye shows. isNew: the rule under it, each half with a mark of its own
@Composable
fun PasswordBox(label: Int, value: String, tried: Boolean, isNew: Boolean = false, box: Modifier = Modifier, onChange: (String) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    var shows by remember { mutableStateOf(false) }
    var focused by remember { mutableStateOf(false) }
    var settled by remember { mutableStateOf(false) }
    val keys = LocalFocusManager.current
    LaunchedEffect(value) {
        settled = false
        if (value.isNotEmpty()) {
            delay(1000)
            settled = true
        }
    }
    val error = if (isNew) NewPassword.error(value) else R.string.password_missing.takeIf { value.isEmpty() }
    val wrong = error?.takeIf { tried || isNew && settled }
    val spoken = stringResource(label)
    Text(spoken, Modifier.semantics { hideFromAccessibility() }, colours.quiet, style = archivo(14, 500))
    BasicTextField(
        value, onChange,
        box.fillMaxWidth().onFocusChanged { focused = it.isFocused }.semantics {
            contentDescription = spoken
            contentType = if (isNew) ContentType.NewPassword else ContentType.Password
        },
        textStyle = archivo(16).copy(color = colours.ink), cursorBrush = SolidColor(colours.ink), singleLine = true,
        keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, KeyboardType.Password, ImeAction.Done),
        keyboardActions = KeyboardActions { keys.clearFocus() },
        visualTransformation = if (shows) VisualTransformation.None else PasswordVisualTransformation(),
    ) { input ->
        val shape = RoundedCornerShape(8.dp)
        Row(
            Modifier.heightIn(min = 48.dp).background(colours.inset, shape).border(if (focused) 2.dp else 1.dp, if (wrong != null) colours.wrong else if (focused) colours.ink else colours.fieldEdge, shape),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f).padding(start = 12.dp), propagateMinConstraints = true) { input() }
            IconButton({ shows = !shows }) {
                Icon(painterResource(if (shows) R.drawable.eye_off else R.drawable.eye), stringResource(if (shows) R.string.hide_password else R.string.show_password), tint = colours.quiet)
            }
        }
    }
    if (!isNew) {
        if (wrong != null) WrongText(stringResource(wrong))
        return@Column
    }

    @Composable
    fun rule(met: Boolean, text: Int, count: String = "") = Row(
        Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
    ) {
        FieldMark(met, wrong != null)
        Text(stringResource(text), Modifier.weight(1f), colours.quiet, style = archivo(14))
        if (!met) Text(count, color = colours.quiet, style = archivo(14).figures())
    }
    rule(NewPassword.isLong(value), R.string.ten_characters, stringResource(R.string.of_10, NewPassword.length(value)))
    rule(NewPassword.hasSymbol(value), R.string.a_symbol)
    if (wrong == R.string.password_too_long) WrongText(stringResource(wrong))
}

// What the API asks for before it changes the email or closes the account: the password, or a fresh sign-in from a member
// who has none. null: they closed the sheet
// shortcut: with Google only. Apple answers on a web page of its own (openApplePage), to add here once it's switched on
private suspend fun confirmation(context: Context, account: Account, password: String): JSONObject? {
    if (account.hasPassword) return JSONObject().put("password", password)
    if (account.confirmWith != Provider.Google || Provider.Google !in Provider.ready) throw ApiError(null, context.getString(R.string.cant_confirm))
    return googleProof(context)?.let { JSONObject().put("provider", "google").put("idToken", it.idToken) }
}

// " Google asks you to confirm it's you." for a member with no password
@Composable
private fun asks(account: Account) = if (account.hasPassword) "" else stringResource(R.string.asks_you, account.confirmWith?.title.orEmpty())

// Every form here: its boxes, then Cancel and the button that sends it. ready: nothing is left to fix. send: gets the way to
// slide it shut
@Composable
private fun AccountForm(
    session: Session, title: Int, about: String?, go: Int, going: Int, ready: Boolean, onTried: () -> Unit, onClose: () -> Unit, red: Boolean = false,
    send: suspend (close: () -> Unit) -> Unit, boxes: @Composable ColumnScope.() -> Unit,
) {
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val keys = LocalFocusManager.current
    FormSheet(onClose, sending, fits = true, foot = { close ->
        val inner = LocalFocusManager.current // the sheet is a window of its own
        SideBySide({ MainButton(stringResource(R.string.cancel), !sending, { close {} }, outline = true) }) {
            MainButton(stringResource(if (sending) going else go), !sending, {
                onTried()
                if (!ready) return@MainButton
                keys.clearFocus()
                inner.clearFocus()
                sending = true
                error = null
                // The session's scope, so turning the phone doesn't stop it halfway
                session.viewModelScope.launch {
                    try {
                        send { close {} }
                    } catch (e: ApiError) {
                        error = e
                    } finally {
                        sending = false
                    }
                }
            }, red = red)
        }
    }) {
        SheetTitle(stringResource(title), about)
        boxes()
        error?.let { WrongText(it.text(), 14) }
    }
}

@Composable
fun NameForm(session: Session, account: Account, onClose: () -> Unit, onSaved: () -> Unit) {
    var first by remember { mutableStateOf(account.firstName.orEmpty()) }
    var last by remember { mutableStateOf(account.lastName.orEmpty()) }
    var tried by remember { mutableStateOf(false) }
    AccountForm(session, R.string.your_name, null, R.string.save, R.string.saving, first.isNotBlank() && last.isNotBlank(), { tried = true }, onClose, send = { close ->
        session.saveName(first.trim(), last.trim())
        onSaved()
        close()
    }) {
        FormBox(stringResource(R.string.first_name), first, BoxKind.Words(100), Check(R.string.first_name_missing.takeIf { first.isBlank() }), tried = tried) { first = it }
        FormBox(stringResource(R.string.last_name), last, BoxKind.Words(100), Check(R.string.last_name_missing.takeIf { last.isBlank() }), tried = tried) { last = it }
    }
}

// It only emails a link to the new address: nothing changes until that's opened
@Composable
fun EmailForm(session: Session, account: Account, onClose: () -> Unit, onSent: (String) -> Unit) {
    val context = LocalContext.current
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    val wrong = LoginRules.emailError(email.trim())
    AccountForm(
        session, R.string.change_email, stringResource(R.string.change_email_about) + asks(account), R.string.send_link, R.string.sending,
        wrong == null && (!account.hasPassword || password.isNotEmpty()), { tried = true }, onClose, send = { close ->
            confirmation(context, account, password)?.let {
                session.changeEmail(email.trim(), it)
                onSent(email.trim())
                close()
            }
        },
    ) {
        FormBox(stringResource(R.string.new_email), email, BoxKind.Email, Check(wrong), hint = stringResource(R.string.email_example), tried = tried) { email = it }
        if (account.hasPassword) PasswordBox(R.string.password, password, tried) { password = it }
    }
}

@Composable
fun PasswordForm(session: Session, onClose: () -> Unit, onSaved: () -> Unit) {
    var current by remember { mutableStateOf("") }
    var new by remember { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    AccountForm(
        session, R.string.change_password, null, R.string.change_password, R.string.saving, current.isNotEmpty() && NewPassword.error(new) == null, { tried = true }, onClose, send = { close ->
            session.changePassword(current, new)
            onSaved()
            close()
        },
    ) {
        PasswordBox(R.string.current_password, current, tried) { current = it }
        PasswordBox(R.string.new_password, new, tried, isNew = true) { new = it }
    }
}

// Their password, then the key to add to the app and the code it shows, then the recovery codes to keep
@Composable
fun TwoFactorForm(session: Session, email: String, onClose: () -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var password by remember { mutableStateOf("") }
    var key by remember { mutableStateOf<String?>(null) }
    var code by remember { mutableStateOf("") }
    var codes by remember { mutableStateOf<List<String>?>(null) }
    var tried by remember { mutableStateOf(false) }
    var copied by remember { mutableStateOf(false) }
    var noApp by remember { mutableStateOf(false) }
    val mono = archivo(15, 500).copy(fontFamily = FontFamily.Monospace)

    val kept = codes
    val secret = key
    if (kept != null) {
        // Locked: a slip would lose them
        FormSheet(onClose, true, fits = true, foot = { _ ->
            SideBySide({
                MainButton(stringResource(R.string.save_or_send), true, {
                    scope.launch { context.shareFile("repnetic-recovery-codes.txt", "text/plain", resources.getString(R.string.recovery_codes)) { it.write(kept.joinToString("\n").toByteArray()) } }
                }, outline = true)
            }) {
                MainButton(stringResource(R.string.codes_saved), true, {
                    File(context.cacheDir, "shared/repnetic-recovery-codes.txt").delete()
                    session.viewModelScope.launch { session.end(R.string.two_factor_is_on) }
                })
            }
        }) {
            SheetTitle(stringResource(R.string.save_codes), stringResource(R.string.save_codes_about))
            Column(Modifier.group().padding(16.dp), Arrangement.spacedBy(12.dp)) {
                kept.chunked(2).forEach { pair -> Row { pair.forEach { Text(it, Modifier.weight(1f), colours.ink, style = mono) } } }
            }
        }
        return
    }
    if (secret == null) AccountForm(
        session, R.string.turn_on_two_factor, stringResource(R.string.two_factor_start), R.string.carry_on, R.string.starting, password.isNotEmpty(), { tried = true }, onClose, send = {
            key = session.startTwoFactor(password)
            tried = false
        },
    ) { PasswordBox(R.string.password, password, tried) { password = it } }
    else AccountForm(
        session, R.string.add_to_authenticator, stringResource(R.string.add_to_authenticator_about), R.string.turn_on_two_factor, R.string.checking,
        LoginRules.codeError(code, false) == null, { tried = true }, onClose, send = { codes = session.confirmTwoFactor(code) },
    ) {
        Column(Modifier.group().padding(16.dp), Arrangement.spacedBy(12.dp)) {
            MainButton(stringResource(R.string.open_authenticator), true, {
                val link = Uri.Builder().scheme("otpauth").authority("totp").appendPath("Repnetic:${email.replace(":", "")}").appendQueryParameter("secret", secret).appendQueryParameter("issuer", "Repnetic").build()
                noApp = try {
                    context.startActivity(Intent(Intent.ACTION_VIEW, link))
                    false
                } catch (_: ActivityNotFoundException) {
                    true
                }
            }, outline = true)
            if (noApp) WrongText(stringResource(R.string.no_authenticator))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                    Text(stringResource(R.string.type_this_key), color = colours.quiet, style = archivo(13))
                    Text(secret.chunked(4).joinToString(" "), color = colours.ink, style = mono)
                }
                PillButton(stringResource(if (copied) R.string.copied else R.string.copy_key), {
                    val clip = ClipData.newPlainText("Repnetic", secret)
                    // Android then doesn't show it in its preview
                    if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
                    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                    copied = true
                })
            }
        }
        FormBox(stringResource(R.string.code_short), code, BoxKind.Digits(6), Check(LoginRules.codeError(code, false)), hint = "123456", tried = tried) { code = it }
    }
}

@Composable
fun TwoFactorOffForm(session: Session, onClose: () -> Unit) {
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var recovery by remember { mutableStateOf(false) }
    var tried by remember { mutableStateOf(false) }
    val wrong = LoginRules.codeError(code, recovery)
    AccountForm(
        session, R.string.turn_off_two_factor, stringResource(R.string.two_factor_off_about), R.string.turn_off_two_factor, R.string.checking, password.isNotEmpty() && wrong == null, { tried = true }, onClose, red = true,
        send = { session.turnOffTwoFactor(password, code) },
    ) {
        PasswordBox(R.string.password, password, tried) { password = it }
        Column {
            key(recovery) {
                FormBox(stringResource(if (recovery) R.string.recovery_code else R.string.code), code, if (recovery) BoxKind.Recovery else BoxKind.Digits(6), Check(wrong), tried = tried) { code = it }
            }
            QuietButton(stringResource(if (recovery) R.string.use_app_code else R.string.use_recovery_code), Modifier.offset(x = (-12).dp), quiet = true) {
                recovery = !recovery
                code = ""
                tried = false
            }
        }
    }
}

// Deactivates it, or deletes it and everything in it
@Composable
fun CloseForm(session: Session, account: Account, forGood: Boolean, onClose: () -> Unit) {
    val context = LocalContext.current
    var password by remember { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    AccountForm(
        session, if (forGood) R.string.delete_account else R.string.deactivate_account, stringResource(if (forGood) R.string.delete_account_about else R.string.deactivate_about) + asks(account),
        if (forGood) R.string.delete_for_good else R.string.deactivate_account, if (forGood) R.string.deleting else R.string.deactivating, !account.hasPassword || password.isNotEmpty(), { tried = true }, onClose, red = true,
        send = { confirmation(context, account, password)?.let { session.close(it, forGood) } },
    ) { if (account.hasPassword) PasswordBox(R.string.password, password, tried) { password = it } }
}
