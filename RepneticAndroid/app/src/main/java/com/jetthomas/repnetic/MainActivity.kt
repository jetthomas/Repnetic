package com.jetthomas.repnetic

import android.content.Context
import android.content.Intent
import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LifecycleStartEffect
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val session: Session by viewModels()

    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        applyOverrideConfiguration(Words.config(base))
        Words.readNames(this)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) tapped(intent)
        setContent {
            RepneticTheme(session.settings.look) {
                // The phone's own clock and battery, dark on a light page and light on a dark one
                val isDark = colours.isDark
                LaunchedEffect(isDark) {
                    val style = if (isDark) SystemBarStyle.dark(AndroidColor.TRANSPARENT) else SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                    enableEdgeToEdge(style, style)
                }
                when (val phase = session.phase) {
                    Session.Phase.Opening -> Centred { Brand() }
                    is Session.Phase.NoAnswer -> Centred {
                        Brand()
                        Text(phase.error.text(), color = colours.ink, style = archivo(16), textAlign = TextAlign.Center)
                        MainButton(stringResource(R.string.try_again), true, session::open)
                    }
                    Session.Phase.LoggedOut -> FrontDoor(session)
                    Session.Phase.LoggedIn -> MemberScreen(session)
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        session.endOwed()
    }

    // From AppleReturn, or an alert
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.takeIf { it.host == "apple" }?.let(session::appleAnswered)
        tapped(intent)
    }

    private fun tapped(intent: Intent) {
        intent.getStringExtra(Alerts.KIND)?.let { session.tapped = Alerts.Kind.valueOf(it) }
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

// The app once logged in: first what a member has to answer before it opens, then the tabs
@Composable
private fun MemberScreen(session: Session) {
    val context = LocalContext.current
    val policy = remember { Policy.read(context) }
    val account = session.account
    val workouts = session.workouts
    val calories = session.calories
    val stats = session.stats
    val coaching = session.coaching
    LifecycleResumeEffect(session) {
        session.refresh()
        onPauseOrDispose {}
    }
    // Picked here or on the website: the whole app opens again in it, as the website does. None picked yet: this one's,
    // for the emails and the website too
    val activity = LocalActivity.current
    LaunchedEffect(account?.language, account == null) {
        val picked = account?.language
        if (account == null) return@LaunchedEffect
        if (picked == null) {
            if (Words.language != "en") fails { session.saveLanguage(Words.language) }
        } else if (picked != Words.language && Words.languages.any { it.code == picked }) {
            session.settings.language = picked
            activity?.recreate()
        }
    }
    LifecycleStartEffect(session) { // the phone put down: a change to the workout goes to the account now
        onStopOrDispose { session.workouts?.sync?.sendNow() }
    }
    if (account == null || workouts == null || calories == null || stats == null || coaching == null) {
        val error = session.accountError
        Centred {
            Brand()
            if (error != null) {
                Text(error.text(), color = colours.ink, style = archivo(16), textAlign = TextAlign.Center)
                MainButton(stringResource(R.string.try_again), true, session::refresh)
            }
        }
    } else if (!account.ageChecked) {
        AgeGate(session)
    } else if (policy.isDue(account.privacyAccepted)) {
        PrivacyGate(session, policy, changed = account.privacyAccepted != null)
    } else {
        key(session.userId) { Opened(session, account, workouts, calories, stats, coaching) }
    }
}

// Who a page or a pop-up is for, and the way to another tab, or to a page over this one
class Member(
    val workouts: Workouts, val calories: Calories, val stats: Stats, val coaching: Coaching, val settings: Settings, val account: Account,
    val go: (TabName) -> Unit, val open: (AppPage) -> Unit, val openClient: (id: Int, workout: Int?) -> Unit,
) {
    val plus get() = account.plus
}

val LocalMember = staticCompositionLocalOf<Member> { error("Only once a member is logged in") }

@Composable
private fun Opened(session: Session, account: Account, workouts: Workouts, calories: Calories, stats: Stats, coaching: Coaching) {
    val settings = session.settings
    val userId = session.userId
    var tab by rememberSaveable { mutableStateOf(TabName.Home) }
    var page by rememberSaveable { mutableStateOf<AppPage?>(null) } // over the tab's own
    var client by rememberSaveable { mutableIntStateOf(0) } // whose page that is, for a PT, and which workout of theirs
    var clientWorkout by rememberSaveable { mutableIntStateOf(0) }
    fun go(to: TabName) {
        tab = to
        page = null
    }
    var isOver by remember { mutableStateOf(settings.sawFirstDay(userId)) } // the first visit
    var began by remember { mutableStateOf(false) } // stays until it's over: its own saves mean there's something here
    var asked by remember { mutableStateOf(false) } // its lists came, or can't
    fun hasSomething() = !workouts.history.isNullOrEmpty() || !workouts.routines.isNullOrEmpty() || calories.target != null
    fun endFirstVisit() {
        settings.setSawFirstDay(userId)
        isOver = true
    }

    // Once there's something here, the next visit needn't wait to find out
    LaunchedEffect(Unit) {
        if (isOver) return@LaunchedEffect
        suspend fun attempt(work: suspend () -> Unit) = try {
            work()
        } catch (_: ApiError) {
        }
        coroutineScope {
            launch { attempt(workouts::loadLists) }
            launch { workouts.loadInvites() }
            launch { attempt(calories::loadProfile) }
        }
        if (!began && hasSomething()) endFirstVisit()
        asked = true
    }

    // Nothing here yet, and no PT's invite to answer first. Home's: a new member who accepts one goes to the PT tab
    // first. null: not known yet
    val isFirst = when {
        isOver || tab != TabName.Home -> false
        began -> true
        workouts.draft != null || workouts.stillToSend > 0 || workouts.refused != null || !workouts.invites.isNullOrEmpty() || hasSomething() -> false
        workouts.sync.isChecked && workouts.routines != null && workouts.history != null && workouts.invites != null && calories.hasProfile -> true
        else -> if (asked) false else null // it couldn't load: Home says so
    }
    CompositionLocalProvider(LocalMember provides remember(account, workouts, calories, stats) {
        Member(workouts, calories, stats, coaching, settings, account, ::go, { page = it }) { id, workout ->
            client = id
            if (workout != null) clientWorkout = workout
            page = if (workout == null) AppPage.Client else AppPage.ClientWorkout
        }
    }) {
        when (isFirst) {
            true -> {
                LaunchedEffect(Unit) { began = true }
                FirstDay(::endFirstVisit)
            }
            false -> Tabs(session, account, calories, tab, page, client, clientWorkout, { page = page?.over }, ::go)
            null -> Centred { Brand() } // not one that then turns into the other
        }
    }
}

enum class TabName(val icon: Int, val title: Int) {
    Home(R.drawable.house, R.string.home), Workout(R.drawable.dumbbell, R.string.workout), Calories(R.drawable.utensils, R.string.calories),
    Clients(R.drawable.people, R.string.clients), Coach(R.drawable.person_tick, R.string.pt), Account(R.drawable.person, R.string.account)
}

// What opens over a tab's own page, and closes on leaving the tab
enum class AppPage {
    Progress, Recipes, WorkoutSettings, FoodSettings, AppSettings, SignIn, YourData, Help, MyExercises, Importing, Coach, Client, ClientWorkout;

    // Some open over another of them
    val over get() = when (this) {
        MyExercises, Importing -> WorkoutSettings
        ClientWorkout -> Client
        else -> null
    }
}

// How much of a page's end is under the floating bar, to scroll clear of it. The same while typing, when the bar
// is away, or the page would jump once the keyboard goes
val LocalBarSpace = compositionLocalOf { 0.dp }

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Tabs(session: Session, account: Account, calories: Calories, tab: TabName, page: AppPage?, client: Int, clientWorkout: Int, back: () -> Unit, go: (TabName) -> Unit) {
    val kept = rememberSaveableStateHolder() // where each tab was
    val typing = WindowInsets.isImeVisible // the bar goes, to leave room
    val under = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding() + 8.dp
    BackHandler(tab != TabName.Home) { go(TabName.Home) }
    BackHandler(page != null, back)
    LaunchedEffect(page) { if (page == null) AppPage.entries.forEach(kept::removeState) } // opened again, it starts at its top
    // Switched off in Account. A workout still needs its page while one is open
    val settings = session.settings
    val shown = TabName.entries.filter {
        when (it) {
            TabName.Workout -> settings.showsWorkout || LocalMember.current.workouts.current != null
            TabName.Calories -> settings.showsCalories
            TabName.Clients -> account.isCoach
            TabName.Coach -> !account.isCoach && (account.hasPt || account.pastPt) // a PT's own one is in Account
            else -> true
        }
    }
    LaunchedEffect(session.tapped) {
        when (session.tapped) {
            Alerts.Kind.Train, Alerts.Kind.Rest -> {
                session.tapped = null
                go(if (TabName.Workout in shown) TabName.Workout else TabName.Home)
            }
            Alerts.Kind.Weigh -> go(TabName.Account) // which opens the weigh-in
            null -> {}
        }
    }
    if (tab !in shown) LaunchedEffect(Unit) { go(TabName.Home) }
    KeepReminders()
    val coaching = LocalMember.current.coaching
    val chats = account.isCoach || account.hasPt || account.pastPt
    val isOnScreen = isOnScreen()
    LaunchedEffect(chats, isOnScreen) { if (chats && isOnScreen) coaching.listen() }
    Box(Modifier.fillMaxSize().background(colours.page)) {
        CompositionLocalProvider(LocalBarSpace provides under + barHeight + 8.dp) {
            Box(Modifier.fillMaxSize().statusBarsPadding().imePadding()) {
                key(tab) {
                    AnimatedContent(page, transitionSpec = {
                        val way = if (targetState == initialState?.over) -1 else 1
                        slideInHorizontally { way * it / 6 } + fadeIn() togetherWith slideOutHorizontally { -way * it / 6 } + fadeOut(tween(120))
                    }) { page ->
                        kept.SaveableStateProvider(page ?: tab) {
                            when (page) {
                                AppPage.Progress -> ProgressScreen(tab, back)
                                AppPage.Recipes -> RecipesScreen(back)
                                AppPage.WorkoutSettings -> WorkoutSettings(session.settings, back)
                                AppPage.FoodSettings -> FoodSettings(session.settings, back)
                                AppPage.AppSettings -> AppSettings(session, back)
                                AppPage.SignIn -> SignInSettings(session, account, back)
                                AppPage.YourData -> DataSettings(session, account, back)
                                AppPage.Help -> HelpSettings(session, account, back)
                                AppPage.MyExercises -> MyExercises(back)
                                AppPage.Importing -> ImportScreen(session, back)
                                AppPage.Coach -> CoachScreen(back)
                                AppPage.Client -> ClientPage(client, back)
                                AppPage.ClientWorkout -> ClientWorkout(client, clientWorkout, back)
                                null -> when (tab) {
                                    TabName.Home -> HomeScreen()
                                    TabName.Workout -> WorkoutScreen()
                                    TabName.Calories -> CaloriesScreen(calories, account, session.settings)
                                    TabName.Clients -> ClientsScreen()
                                    TabName.Coach -> CoachScreen()
                                    TabName.Account -> AccountScreen(session, account)
                                }
                            }
                        }
                    }
                }
            }
        }
        if (!typing) FloatingBar(tab, shown, {
            when (it) {
                TabName.Clients -> coaching.unread(asPt = true)
                TabName.Coach -> coaching.unread(asPt = false)
                TabName.Account -> if (account.isCoach) coaching.unread(asPt = false) else 0
                else -> 0
            }
        }, go, Modifier.align(Alignment.BottomCenter), under)
    }
    LocalMember.current.workouts.sync.ask?.let { DraftAsk(it) }
    ExportSheet(session.exporting)
}

private val barHeight = 64.dp

// Over the page, as the iPhone's: the pill behind the open tab slides to the next, and the page fades out under it.
// unread: new messages behind a tab
@Composable
private fun FloatingBar(tab: TabName, shown: List<TabName>, unread: (TabName) -> Int, onPick: (TabName) -> Unit, modifier: Modifier, under: Dp) = BoxWithConstraints(
    modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, colours.page))).padding(top = 16.dp, bottom = under),
    Alignment.Center,
) {
    val tabWidth = min(84.dp, (maxWidth - 32.dp) / shown.size)
    val at by animateDpAsState(tabWidth * shown.indexOf(tab).coerceAtLeast(0), spring(stiffness = Spring.StiffnessMediumLow))
    Box(
        Modifier.shadow(12.dp, CircleShape).background(colours.bar, CircleShape).border(1.dp, colours.barEdge, CircleShape).padding(4.dp)
            .height(barHeight - 8.dp),
    ) {
        Box(Modifier.offset { IntOffset(at.roundToPx(), 0) }.width(tabWidth).fillMaxHeight().background(colours.barPicked, CircleShape))
        CapText(1.2f) {
            Row(Modifier.selectableGroup()) {
                shown.forEach { choice ->
                    val colour = if (choice == tab) colours.ink else colours.quiet
                    val new = unread(choice)
                    val said = if (new > 0) stringResource(R.string.count_new, countText(new)) else ""
                    Column(
                        Modifier.width(tabWidth).fillMaxHeight().clip(CircleShape).selectable(choice == tab, role = Role.Tab) { onPick(choice) }.semantics { if (new > 0) stateDescription = said },
                        Arrangement.Center, Alignment.CenterHorizontally,
                    ) {
                        Box {
                            Icon(painterResource(choice.icon), null, tint = colour)
                            CountBadge(new, Modifier.align(Alignment.TopEnd).offset(12.dp, (-4).dp))
                        }
                        Text(stringResource(choice.title), color = colour, maxLines = 1, style = archivo(12, 600))
                    }
                }
            }
        }
    }
}

// A tab's page: scrolls, with a comfortable width on a tablet
@Composable
fun Page(content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = LocalBarSpace.current).padding(16.dp).wrapContentWidth().widthIn(max = 672.dp).fillMaxWidth(),
    Arrangement.spacedBy(16.dp),
    content = content,
)
