package com.jetthomas.repnetic

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PageSize
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import org.json.JSONObject

// What's typed to make an account, apart from the email, which Log in has too
data class NewMember(
    val first: String = "", val last: String = "", val password: String = "", val born: BirthDate = BirthDate(),
    val marketing: Boolean = false, // never ticked for them: a yes has to be theirs
) {
    fun sent(email: String, captcha: String): JSONObject = JSONObject().put("firstName", first.trim()).put("lastName", last.trim()).put("email", email)
        .put("password", password).put("birthDate", "${born.date}").put("marketing", marketing).put("captcha", captcha)
}

enum class DoorPage { Welcome, LogIn, Create, Inbox }

// Nobody is logged in yet: the page that's open, and what one page hands to the next
class Door(private val session: Session, page: MutableState<DoorPage>, email: MutableState<String>, challenge: MutableState<String?>) {
    var page by page
        private set
    var email by email
    var challenge by challenge // two-factor is on: Log in asks for a code
    var typed by mutableStateOf(NewMember()) // never written to the phone: it holds their password

    fun go(to: DoorPage) {
        page = to
        if (to != DoorPage.LogIn) session.notice = null
    }

    // Log in, which says why in green
    fun toLogIn(why: Int) {
        go(DoorPage.LogIn)
        session.notice = why
    }

    fun toLogIn(refused: ApiError) = toLogIn(if (refused.status == 403) R.string.is_deactivated else R.string.has_password)
}

@Composable
fun FrontDoor(session: Session) {
    // Someone who has had an account on this phone needn't be told what the app is
    val page = rememberSaveable { mutableStateOf(if (session.settings.isKnown) DoorPage.LogIn else DoorPage.Welcome) }
    val email = rememberSaveable { mutableStateOf("") }
    val challenge = rememberSaveable { mutableStateOf<String?>(null) }
    val door = remember { Door(session, page, email, challenge) }
    // Android closed the app while they were in their email, and the password went with it
    if (door.page == DoorPage.Inbox && door.typed.password.isEmpty()) LaunchedEffect(Unit) { door.toLogIn(R.string.open_link_first) }
    when (door.page) {
        DoorPage.Welcome -> Welcome(door)
        DoorPage.LogIn -> {
            BackHandler(!session.settings.isKnown) { door.go(DoorPage.Welcome) }
            LoginScreen(session, door)
        }
        DoorPage.Create -> {
            BackHandler { door.go(if (session.settings.isKnown) DoorPage.LogIn else DoorPage.Welcome) }
            CreateAccount(session, door)
        }
        DoorPage.Inbox -> {
            BackHandler { door.go(DoorPage.Create) }
            CheckEmail(session, door)
        }
    }
}

// The first time the app opens

@Composable
private fun Welcome(door: Door) = Column(Modifier.fillMaxSize().background(colours.page).safeDrawingPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
    BoxWithConstraints(Modifier.weight(1f)) {
        val width = maxWidth
        val short = maxHeight < 520.dp // the headline matters more than the logo
        Column(Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterHorizontally) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                if (!short) Box(Modifier.padding(vertical = 16.dp)) { Brand() }
                Cards(((width - 280.dp) / 2).coerceAtLeast(16.dp))
            }
            Column(Modifier.widthIn(max = 432.dp).padding(horizontal = 28.dp, vertical = 20.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
                Heading(stringResource(R.string.welcome_title), 34, align = TextAlign.Center)
                Text(stringResource(R.string.welcome_about), color = colours.quiet, textAlign = TextAlign.Center, style = archivo(15))
            }
        }
    }
    Column(Modifier.widthIn(max = 432.dp).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(10.dp)) {
        MainButton(stringResource(R.string.create_free), true, { door.go(DoorPage.Create) })
        MainButton(stringResource(R.string.log_in), true, { door.go(DoorPage.LogIn) }, outline = true)
    }
}

@Composable
private fun Cards(edge: Dp) {
    val cards = listOf<@Composable () -> Unit>({ UpNext() }, { ExampleCalories() }, { AlsoIn() })
    val pager = rememberPagerState { cards.size }
    val scope = rememberCoroutineScope()
    HorizontalPager(
        pager, contentPadding = PaddingValues(horizontal = edge, vertical = 12.dp), pageSize = PageSize.Fixed(280.dp), pageSpacing = 16.dp,
        beyondViewportPageCount = 2, verticalAlignment = Alignment.Top,
    ) { Box(Modifier.hero().heightIn(min = 292.dp)) { cards[it]() } }
    Row {
        cards.indices.forEach { i ->
            val said = stringResource(R.string.card_of, i + 1, cards.size)
            val on = i == pager.currentPage
            Box(
                Modifier.selectable(on, role = Role.Tab) { scope.launch { pager.animateScrollToPage(i) } }.heightIn(min = 48.dp).padding(horizontal = 10.dp).semantics { contentDescription = said },
                Alignment.Center,
            ) { Box(Modifier.size(if (on) 22.dp else 8.dp, 8.dp).background(if (on) colours.ink else colours.fieldEdge, CircleShape)) }
        }
    }
}

@Composable
private fun UpNext() = Column(Modifier.heightIn(min = 292.dp).padding(vertical = 20.dp), Arrangement.SpaceBetween) {
    Column(Modifier.padding(horizontal = 20.dp)) {
        Text(stringResource(R.string.up_next), color = colours.quiet, style = archivo(14))
        Text(stringResource(R.string.example_routine), color = colours.ink, style = archivo(28, 700, 75f))
    }
    Barbell(listOf(20.0, 10.0), WeightUnit.kg, Modifier.padding(horizontal = 1.dp))
    Text(stringResource(R.string.example_lift), Modifier.padding(horizontal = 20.dp), colours.ink, style = archivo(16, 600))
}

@Composable
private fun ExampleCalories() = Column(Modifier.padding(20.dp), Arrangement.spacedBy(14.dp)) {
    val macros = listOf(
        Macro(R.string.protein, 121.0, 180, colours.plates[1]), Macro(R.string.carbs, 148.0, 250, colours.plates[2]), Macro(R.string.fat, 40.0, 70, colours.plates[3]),
    )
    Text(stringResource(R.string.calories), color = colours.ink, style = archivo(22, 700, 75f))
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Rings(macros, 110.dp)
        Column {
            Text("914", color = colours.ink, style = archivo(34, 700, 75f))
            Text(stringResource(R.string.kcal_left), color = colours.quiet, style = archivo(14))
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) { macros.forEach { MacroLine(it) } }
}

@Composable
private fun AlsoIn() = Column(Modifier.padding(20.dp), Arrangement.spacedBy(20.dp)) {
    @Composable
    fun line(@DrawableRes icon: Int, text: Int) = Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(painterResource(icon), null, Modifier.size(22.dp), colours.quiet)
        Text(stringResource(text), color = colours.ink, style = archivo(15))
    }
    Text(stringResource(R.string.also_in), color = colours.ink, style = archivo(22, 700, 75f))
    line(R.drawable.dumbbell, R.string.also_sets)
    line(R.drawable.grid, R.string.also_plans)
    line(R.drawable.calendar, R.string.also_history)
    line(R.drawable.timer, R.string.also_offline)
}

// Making an account

// A card in the middle of the page, as Log in's
@Composable
private fun FormCard(title: Int, content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().background(colours.page).safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
    Arrangement.Center, Alignment.CenterHorizontally,
) {
    Column(Modifier.widthIn(max = 432.dp).panel().padding(horizontal = 28.dp, vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        PlateDots()
        Heading(stringResource(title), 38, Modifier.padding(top = 16.dp, bottom = 24.dp), TextAlign.Center)
        content()
    }
}

@Composable
private fun CreateAccount(session: Session, door: Door) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val keys = LocalFocusManager.current
    val check = remember { RobotCheck() }
    val (firstBox, lastBox, bornBox, emailBox) = remember { List(4) { FocusRequester() } }
    val passwordBox = remember { FocusRequester() }
    var tried by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val typed = door.typed
    val emailWrong = LoginRules.emailError(door.email.trim())

    fun send(work: suspend () -> Unit) {
        if (loading) return
        keys.clearFocus()
        loading = true
        error = null
        session.viewModelScope.launch {
            try {
                work()
            } catch (e: ApiError) {
                error = e
            } finally {
                loading = false
            }
        }
    }

    fun create() {
        tried = true
        error = null
        val wrong = when {
            typed.first.isBlank() -> firstBox
            typed.last.isBlank() -> lastBox
            typed.born.error() != null -> bornBox
            emailWrong != null -> emailBox
            NewPassword.error(typed.password) != null -> passwordBox
            else -> null
        }
        if (wrong != null) return wrong.requestFocus().let {}
        send {
            val captcha = check.next { error = ApiError(null, resources.getString(it)) } ?: return@send
            door.email = door.email.trim()
            session.signUp(typed, door.email, captcha)
            // The same answer for an email that already has an account, so this doesn't claim a new one
            session.settings.isKnown = true
            door.go(DoorPage.Inbox)
        }
    }

    // Someone who already has an account may need its password or to reactivate it: Log in asks for those
    suspend fun sendProof(proof: SocialProof) = try {
        door.challenge = session.logIn(proof, remember = true, reactivate = false, password = null) // as Log in starts
        if (door.challenge != null) door.go(DoorPage.LogIn)
        Unit
    } catch (e: ApiError) {
        if (e.status != 403 && e.status != 409) throw e
        door.toLogIn(e)
    }

    LaunchedEffect(session.appleProof) {
        val proof = session.appleProof ?: return@LaunchedEffect
        session.appleProof = null
        send { sendProof(proof) }
    }

    FormCard(R.string.create_title) {
        if (Provider.ready.isNotEmpty()) SocialButtons(!loading, first = true) { provider ->
            when (provider) {
                Provider.Apple -> openApplePage(context, session.newAppleState())
                Provider.Google -> send { googleProof(context)?.let { sendProof(it) } }
            }
        }
        Column(Modifier.padding(bottom = 16.dp), Arrangement.spacedBy(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                FormBox(
                    stringResource(R.string.first_name), typed.first, BoxKind.Words(100), Check(R.string.first_name_missing.takeIf { typed.first.isBlank() }),
                    Modifier.weight(1f), Modifier.focusRequester(firstBox), tried = tried,
                ) { door.typed = door.typed.copy(first = it) }
                FormBox(
                    stringResource(R.string.last_name), typed.last, BoxKind.Words(100), Check(R.string.last_name_missing.takeIf { typed.last.isBlank() }),
                    Modifier.weight(1f), Modifier.focusRequester(lastBox), tried = tried,
                ) { door.typed = door.typed.copy(last = it) }
            }
            BirthDateField(typed.born, stringResource(R.string.birth_date_why), tried = tried, first = bornBox) { door.typed = door.typed.copy(born = it) }
            FormBox(
                stringResource(R.string.email), door.email, BoxKind.Email, Check(emailWrong), box = Modifier.focusRequester(emailBox),
                hint = stringResource(R.string.email_example), tried = tried,
            ) { door.email = it }
            PasswordBox(R.string.password, typed.password, tried, isNew = true, box = Modifier.focusRequester(passwordBox)) { door.typed = door.typed.copy(password = it) }
            TickRow(R.string.email_me, typed.marketing) { door.typed = door.typed.copy(marketing = it) }
        }
        ErrorMessage(error)
        MainButton(stringResource(if (loading) R.string.creating else R.string.create_title), !loading, ::create)
        LegalLine(R.string.agree_create, Modifier.padding(top = 16.dp))
        QuietButton(stringResource(R.string.back_to_log_in), Modifier.padding(top = 8.dp), !loading) { door.go(DoorPage.LogIn) }
        RobotCheckBox(check, Modifier.padding(top = if (check.asking) 16.dp else 0.dp))
    }
}

// The link in their email opens the website, which confirms it. Back here, the details they typed log them in
@Composable
private fun CheckEmail(session: Session, door: Door) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val check = remember { RobotCheck() }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }

    fun logIn() {
        loading = true
        error = null
        session.viewModelScope.launch {
            try {
                val captcha = check.next { error = ApiError(null, resources.getString(it)) } ?: return@launch
                door.challenge = session.logIn(door.email, door.typed.password, true, captcha)
                if (door.challenge != null) door.go(DoorPage.LogIn)
            } catch (e: ApiError) {
                when (e.status) {
                    409 -> error = ApiError(409, resources.getString(R.string.not_opened))
                    401, 403 -> door.toLogIn(e) // the email had an account already
                    else -> error = e
                }
            } finally {
                loading = false
            }
        }
    }

    FormCard(R.string.check_email) {
        EmailIcon(64.dp)
        Text(withBold(R.string.sent_to, door.email), Modifier.padding(top = 16.dp), colours.ink, textAlign = TextAlign.Center, style = archivo(16))
        Text(stringResource(R.string.open_it), Modifier.padding(top = 8.dp, bottom = 24.dp), colours.quiet, textAlign = TextAlign.Center, style = archivo(15))
        ErrorMessage(error)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            MainButton(stringResource(R.string.open_email_app), true, { if (!context.openEmail()) error = ApiError(null, resources.getString(R.string.no_email_app)) })
            MainButton(stringResource(if (loading) R.string.checking else R.string.opened_it), !loading, ::logIn, outline = true)
        }
        QuietButton(stringResource(R.string.wrong_address), Modifier.padding(vertical = 12.dp), !loading) { door.go(DoorPage.Create) }
        RobotCheckBox(check, Modifier.padding(bottom = if (check.asking) 16.dp else 0.dp))
        HorizontalDivider(color = colours.cardEdge)
        Heading(stringResource(R.string.nothing_yet), 15, Modifier.padding(top = 20.dp, bottom = 6.dp), TextAlign.Center, 600, 100f)
        Text(stringResource(R.string.nothing_yet_about), color = colours.quiet, textAlign = TextAlign.Center, style = archivo(14))
    }
}

@Composable
private fun EmailIcon(size: Dp) = Box(Modifier.size(size).background(colours.muted, CircleShape), Alignment.Center) {
    Icon(painterResource(R.drawable.mail), null, Modifier.size(size * 0.46f), colours.ink)
}

// The sentence with the email in it in bold
@Composable
private fun withBold(text: Int, part: String): AnnotatedString {
    val line = stringResource(text, part)
    val bold = archivo(14, 700).toSpanStyle().copy(colours.ink, TextUnit.Unspecified)
    return buildAnnotatedString {
        append(line)
        line.indexOf(part).let { addStyle(bold, it, it + part.length) }
    }
}

// False: there's none on this phone
private fun Context.openEmail(): Boolean = try {
    startActivity(Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_EMAIL).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
} catch (_: ActivityNotFoundException) {
    false
}

// A forgotten password

@Composable
fun ForgotSheet(session: Session, door: Door, onClose: () -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val check = remember { RobotCheck() }
    var tried by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var sent by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val email = door.email.trim()
    val wrong = LoginRules.emailError(email)

    FormSheet({
        if (sent) session.notice = R.string.chosen_new
        onClose()
    }, sending, fits = true, foot = { close ->
        val keys = LocalFocusManager.current
        SideBySide({ MainButton(stringResource(if (sent) R.string.done else R.string.cancel), !sending, { close {} }, outline = true) }) {
            if (sent) MainButton(stringResource(R.string.open_email_app), true, { if (!context.openEmail()) error = ApiError(null, resources.getString(R.string.no_email_app)) })
            else MainButton(stringResource(if (sending) R.string.sending else R.string.send_reset_link), !sending, {
                tried = true
                if (wrong != null) return@MainButton
                keys.clearFocus()
                sending = true
                error = null
                session.viewModelScope.launch {
                    try {
                        val captcha = check.next { error = ApiError(null, resources.getString(it)) } ?: return@launch
                        session.forgotPassword(email, captcha)
                        sent = true
                    } catch (e: ApiError) {
                        error = e
                    } finally {
                        sending = false
                    }
                }
            })
        }
    }) {
        if (sent) {
            EmailIcon(56.dp)
            Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, Arrangement.spacedBy(4.dp)) {
                Heading(stringResource(R.string.check_email), 22)
                // The API answers the same whether or not the email has an account
                Text(withBold(R.string.reset_sent, email), color = colours.quiet, style = archivo(14))
            }
            Text(stringResource(R.string.reset_sent_more), color = colours.quiet, style = archivo(14))
            error?.let { WrongText(it.text(), 14) }
        } else {
            SheetTitle(stringResource(R.string.forgot_title), stringResource(R.string.forgot_about))
            FormBox(stringResource(R.string.email), door.email, BoxKind.Email, Check(wrong), hint = stringResource(R.string.email_example), tried = tried) { door.email = it }
            error?.let { WrongText(it.text(), 14) }
            RobotCheckBox(check)
        }
    }
}
