package com.jetthomas.repnetic

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private sealed interface HomeSheet {
    data object Plans : HomeSheet
    data object Calendar : HomeSheet
    data class Past(val id: Int) : HomeSheet
    data class Add(val meal: Meal) : HomeSheet
}

// The first page: this week, the routine to do next, today's calories, the last 7 days, and every workout done
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen() {
    val member = LocalMember.current
    val workouts = member.workouts
    val scope = rememberCoroutineScope()
    val buzz = LocalHapticFeedback.current
    var open by remember { mutableStateOf<HomeSheet?>(null) }
    var all by rememberSaveable { mutableStateOf(false) } // History shows every workout, not only the latest
    var error by remember { mutableStateOf<ApiError?>(null) }
    var pulled by remember { mutableStateOf(false) }

    suspend fun load() {
        try {
            workouts.loadLists()
            error = null
        } catch (e: ApiError) {
            // Without signal, what was kept from last time is shown and says enough
            if (e.isAnswer || workouts.history == null) error = e
        }
    }

    suspend fun older() {
        if (workouts.hasMore) try {
            workouts.loadOlder()
        } catch (e: ApiError) {
            error = e
        }
    }
    LaunchedEffect(workouts) { load() }
    LaunchedEffect(workouts) { workouts.loadInvites() }

    PullToRefreshBox(pulled, {
        pulled = true
        scope.launch {
            workouts.loadInvites()
            load()
            pulled = false
        }
    }, Modifier.fillMaxSize()) {
        val history = workouts.history.orEmpty()
        val shown = if (all) history else history.take(5)
        LazyColumn(
            Modifier.fillMaxSize().wrapContentWidth().widthIn(max = 672.dp).fillMaxWidth(),
            contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 16.dp + LocalBarSpace.current),
        ) {
            item(key = "cards") {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    WeekRow()
                    workouts.invites.orEmpty().forEach { key(it.id) { InviteCard(it) } }
                    val settings = member.settings
                    if (settings.showsWorkout || workouts.draft != null) Top(error == null) { open = HomeSheet.Plans }
                    if (settings.showsWorkout && history.isNotEmpty()) YearRow(seasonal = true)
                    if (workouts.sync.note.isNotEmpty()) Text(workouts.sync.note, color = colours.quiet, style = archivo(14))
                    if (workouts.stillToSend > 0) {
                        Text(pluralStringResource(R.plurals.still_to_send, workouts.stillToSend, workouts.stillToSend), color = colours.quiet, style = archivo(14))
                    }
                    workouts.refused?.let { key(it.clientId) { RefusedCard(it) } }
                    error?.let { WrongText(it.text(), 14) }
                    if (settings.showsCalories) CaloriesCard { open = HomeSheet.Add(it) }
                    if (history.isNotEmpty()) {
                        if (settings.showsWorkout) WeekCard()
                        Row(Modifier.padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            Heading(stringResource(R.string.history), 22, Modifier.weight(1f))
                            PillButton(stringResource(R.string.calendar), { open = HomeSheet.Calendar })
                        }
                    }
                }
            }
            items(shown, key = { it.id }) { workout ->
                PastRow(workout) { open = HomeSheet.Past(workout.id) }
                // More before the end is reached
                if (all && workout.id == shown.last().id) LaunchedEffect(workout.id) { older() }
            }
            if (workouts.hasMore || !all && history.size > 5) item(key = "more") {
                Box(Modifier.padding(top = 8.dp)) {
                    MainButton(stringResource(if (all) R.string.show_older else R.string.show_all), true, { if (all) scope.launch { older() } else all = true }, outline = true)
                }
            }
        }
    }
    val close = { open = null }
    when (val now = open) {
        null -> {}
        HomeSheet.Plans -> PlansSheet(close)
        HomeSheet.Calendar -> CalendarSheet(close)
        is HomeSheet.Past -> PastSheet(now.id, TabName.Home, close)
        is HomeSheet.Add -> FoodSheet(member.calories, member.account, now.meal, "${LocalDate.now()}", null, close) { buzz.performHapticFeedback(HapticFeedbackType.Confirm) }
    }
}

// This week

@Composable
private fun WeekRow() {
    val workouts = LocalMember.current.workouts
    val today = LocalDate.now()
    val all = workouts.days ?: workouts.history?.map { dayOf(it.date) }?.toSet()
    val trained = if (workouts.fillsToday) all?.minus(today) else all // as it was, for a moment
    LaunchedEffect(workouts.fillsToday) {
        if (!workouts.fillsToday) return@LaunchedEffect
        if (coroutineContext[MotionDurationScale]?.scaleFactor != 0f) delay(450) // once Home is on screen
        workouts.fillsToday = false
    }
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(today.text("EEEEdMMMM"), Modifier.weight(1f), colours.quiet, style = archivo(14))
            if (trained == null) Grey(17.dp, Modifier.width(92.dp)) else {
                val weeks = Week.streak(trained)
                if (weeks > 0) Streak(weeks) else Text(
                    stringResource(if (trained.isEmpty()) R.string.no_streak else R.string.new_streak),
                    color = if (trained.isEmpty()) colours.quiet else colours.ink, style = archivo(14, if (trained.isEmpty()) 400 else 700),
                )
            }
        }
        CapText(1.3f) {
            Row {
                Week.days().forEach { day ->
                    val isToday = day == today
                    val did = trained != null && day in trained
                    val ahead = day > today
                    val said = stringResource(if (did) R.string.trained else if (ahead) R.string.coming_up else if (isToday) R.string.today else R.string.no_workout)
                    val name = day.text("EEEE")
                    Column(Modifier.weight(1f).clearAndSetSemantics { contentDescription = "$name, $said" }, Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
                        Text(
                            if (isToday) stringResource(R.string.today_short) else day.text("EEE"), color = if (isToday) colours.ink else colours.quiet, maxLines = 1, softWrap = false,
                            style = archivo(13, if (isToday) 700 else 400),
                        )
                        val back = if (trained == null) colours.muted else if (did) plateRed else if (isToday) colours.ink else if (ahead) Color.Transparent else colours.muted
                        Box(
                            Modifier.size(36.dp).bounces(!isToday || !workouts.fillsToday).background(back, CircleShape).then(if (trained != null && ahead) Modifier.border(1.dp, colours.cardEdge, CircleShape) else Modifier),
                            Alignment.Center,
                        ) {
                            if (did) Icon(painterResource(R.drawable.tick), null, Modifier.size(18.dp), Color.White)
                            else if (trained != null) Text("${day.dayOfMonth}", color = if (isToday) colours.onInk else colours.quiet, style = archivo(14, 600))
                        }
                    }
                }
            }
        }
    }
}

// The number rolls up to the next one
@Composable
private fun Streak(weeks: Int) {
    val line = stringResource(R.string.week_streak, weeks)
    val at = Regex("\\p{Nd}+").find(line)!!.range
    var base by remember { mutableIntStateOf(0) } // the number's baseline, which AnimatedContent doesn't pass on
    @Composable
    fun part(text: String, modifier: Modifier = Modifier, onLayout: (TextLayoutResult) -> Unit = {}) =
        Text(text, modifier, colours.ink, maxLines = 1, onTextLayout = onLayout, style = archivo(14, 700))
    Row(Modifier.clearAndSetSemantics { contentDescription = line }) {
        part(line.take(at.first), Modifier.alignByBaseline())
        AnimatedContent(line.substring(at), Modifier.alignBy { base }, transitionSpec = {
            slideInVertically(tween(450)) { it } + fadeIn(tween(450)) togetherWith slideOutVertically(tween(450)) { -it } + fadeOut(tween(450))
        }) { text -> part(text) { base = it.firstBaseline.roundToInt() } }
        part(line.drop(at.last + 1), Modifier.alignByBaseline())
    }
}

// What to do next

// The workout in progress to go back to, else the routine to do next, else a plain start
@Composable
private fun Top(isLoading: Boolean, plans: () -> Unit) {
    val member = LocalMember.current
    val workouts = member.workouts
    val (routines, history) = workouts.routines to workouts.history
    val draft = workouts.draft
    if (draft != null) Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(stringResource(if (workouts.sync.isFromElsewhere) R.string.in_progress_elsewhere else R.string.in_progress), color = colours.quiet, style = archivo(14))
            Heading(draft.name.ifEmpty { stringResource(R.string.workout) }, 30)
            Text(stringResource(R.string.sets_done, draft.sets.count { it.done }, draft.sets.size), color = colours.quiet, style = archivo(14))
        }
        StartButton(R.string.resume, true) { member.go(TabName.Workout) }
    } else if (routines != null && history != null && workouts.sync.isChecked) {
        val next = nextRoutine(routines, history)
        if (next != null) key(next.first.id) { NextUp(next.first, next.second) } else Column(Modifier.hero().padding(start = 20.dp, top = 20.dp, end = 20.dp, bottom = 8.dp), Arrangement.spacedBy(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Heading(stringResource(R.string.workout), 30)
                val about = if (history.isNotEmpty()) R.string.no_routines_yet else if (routines.isEmpty()) R.string.no_workouts_or_plan else R.string.no_workouts_yet
                Text(stringResource(about), color = colours.quiet, style = archivo(14))
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                if (routines.isEmpty()) MainButton(stringResource(R.string.plans), true, plans, red = true)
                QuietButton(stringResource(R.string.start_empty), quiet = true) {
                    workouts.start()
                    member.go(TabName.Workout)
                }
            }
        }
    } else if (isLoading) NextUpWaiting()
}

@Composable
private fun StartButton(text: Int, enabled: Boolean, onClick: () -> Unit) = MainButton(stringResource(text), enabled, onClick, red = true) {
    Icon(painterResource(R.drawable.play), null, Modifier.padding(end = 6.dp).size(20.dp))
}

@Composable
private fun NextUp(routine: Routine, last: PastWorkout?) {
    val member = LocalMember.current
    val (workouts, settings) = member.workouts to member.settings
    var starting by remember { mutableStateOf(false) }
    val first = routine.exercises[0]
    val unit = settings.unit
    val lift = "${first.exerciseId} ${first.reps}"
    val best = workouts.lifts[lift]
    // The weight its first set opens with. None yet for one never done
    val tip = WorkExercise(exerciseId = first.exerciseId, name = first.name, equipment = first.equipment).with(best ?: Bests()).suggestion(unit)
    val weight = unit.fromKg(tip?.topKg ?: first.weightKg ?: best?.previous?.firstOrNull()?.weightKg ?: 0.0)
    LaunchedEffect(lift, last?.id) {
        // Not asked for when the routine's own weight is all there is to show
        if (member.plus || first.weightKg == null) workouts.findLift(lift, first)
    }

    Column(Modifier.hero().padding(top = 20.dp, bottom = 8.dp), Arrangement.spacedBy(16.dp)) {
        Column(Modifier.padding(horizontal = 20.dp), Arrangement.spacedBy(4.dp)) {
            Text(stringResource(R.string.up_next), color = colours.quiet, style = archivo(14))
            Heading(routine.name, 30)
            if (last != null) Text(stringResource(R.string.last_done, dayOf(last.date).text("EEEdMMM")), color = colours.quiet, style = archivo(14))
        }
        if (first.equipment == "barbell") Barbell(settings.plates(weight, unit, null), unit)
        Column(Modifier.padding(horizontal = 20.dp), Arrangement.spacedBy(2.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    if (weight > 0) stringResource(R.string.lift_and_weight, first.name, "${plain(weight)} $unit") else first.name,
                    Modifier.weight(1f).alignByBaseline(), colours.ink, style = archivo(16, 600),
                )
                Text(stringResource(R.string.first_exercise), Modifier.alignByBaseline(), colours.quiet, style = archivo(13))
            }
            // Its place held while the weight loads
            if (tip != null || member.plus && best == null) Text(
                stringResource(if (tip?.up == true) R.string.up_from_last else R.string.same_as_last), if (tip == null) Modifier.alpha(0f).clearAndSetSemantics {} else Modifier,
                colours.quiet, style = archivo(13),
            )
        }
        Column(Modifier.padding(horizontal = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            StartButton(if (starting) R.string.starting else R.string.start_workout, !starting) {
                starting = true
                workouts.launch({}) {
                    workouts.start(routine)
                    starting = false
                    member.go(TabName.Workout)
                }
            }
            QuietButton(stringResource(R.string.pick_another_routine), quiet = true) { member.go(TabName.Workout) }
        }
    }
}

// Its place held while the lists load, so the cards under it don't move
@Composable
private fun NextUpWaiting() {
    val loading = stringResource(R.string.loading)
    Column(Modifier.hero().padding(top = 20.dp, bottom = 8.dp).clearAndSetSemantics { contentDescription = loading }, Arrangement.spacedBy(16.dp)) {
        Column(Modifier.padding(horizontal = 20.dp), Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.up_next), color = colours.quiet, style = archivo(14))
            Grey(28.dp, Modifier.width(120.dp), 8.dp)
            Grey(14.dp, Modifier.width(150.dp))
        }
        Barbell(emptyList(), LocalMember.current.settings.unit)
        Grey(16.dp, Modifier.padding(horizontal = 20.dp).width(190.dp))
        Column(Modifier.padding(horizontal = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            StartButton(R.string.start_workout, false) {}
            QuietButton(stringResource(R.string.pick_another_routine), enabled = false, quiet = true) {}
        }
    }
}

@Composable
private fun InviteCard(invite: Invite) {
    val member = LocalMember.current
    val workouts = member.workouts
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    fun answer(yes: Boolean) {
        saving = true
        error = null
        workouts.launch({ error = it }) {
            try {
                workouts.answer(invite, yes)
                if (yes) {
                    member.coaching.joined()
                    if (!member.account.isCoach) member.go(TabName.Coach) // a PT's own PT is in Account
                }
            } finally {
                saving = false
            }
        }
    }
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(12.dp)) {
        Heading(stringResource(R.string.wants_to_be_pt, invite.name), 22)
        Text(stringResource(if (member.account.isCoach) R.string.pt_sees else R.string.pt_sees_tab), color = colours.quiet, style = archivo(14))
        error?.let { WrongText(it.text(), 14) }
        SideBySide({ MainButton(stringResource(R.string.decline), !saving, { answer(false) }, outline = true) }) { MainButton(stringResource(R.string.accept), !saving, { answer(true) }) }
    }
}

// A workout the server won't take. Opened again, it can be fixed and finished, instead of losing every set in it
@Composable
private fun RefusedCard(item: Waiting) {
    val member = LocalMember.current
    val workouts = member.workouts
    var isBlocked by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(12.dp)) {
        Heading(stringResource(R.string.workout_not_saved), 22)
        Text(item.why ?: stringResource(R.string.went_wrong), color = colours.wrong, style = archivo(14))
        if (isBlocked) Text(stringResource(R.string.in_progress_first_open), color = colours.ink, style = archivo(14))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            PillButton(stringResource(R.string.open_to_fix), {
                if (workouts.draft != null) isBlocked = true else {
                    workouts.reopen(item)
                    member.go(TabName.Workout)
                }
            })
            QuietButton(stringResource(R.string.discard_it)) { asking = true }
        }
    }
    if (asking) Confirm(stringResource(R.string.discard_title), stringResource(R.string.discard_refused), stringResource(R.string.discard), { workouts.drop(item) }) { asking = false }
}

// Today's calories

@Composable
private fun CaloriesCard(add: (Meal) -> Unit) {
    val member = LocalMember.current
    val calories = member.calories
    var today by remember { mutableStateOf("${LocalDate.now()}") }
    var failed by remember { mutableStateOf(false) }
    var tries by remember { mutableIntStateOf(0) }
    val foods = calories.foods(today).map { it.food }
    LifecycleResumeEffect(Unit) {
        today = "${LocalDate.now()}"
        onPauseOrDispose {}
    }
    LaunchedEffect(today, tries) {
        untilConnected {
            val error = try {
                coroutineScope {
                    launch { calories.load(today) }
                    calories.loadProfile()
                }
                null
            } catch (e: ApiError) {
                e
            }
            failed = error != null
            error.isAnswer
        }
    }

    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        Heading(stringResource(R.string.calories), 22, Modifier.fillMaxWidth().clickable(role = Role.Button) { member.go(TabName.Calories) })
        if (calories.hasProfile && calories.target == null && !calories.skipsTarget) {
            Text(stringResource(R.string.set_a_goal), Modifier.offset(y = (-10).dp), colours.quiet, style = archivo(14))
            MainButton(stringResource(R.string.set_up_calories), true, { member.go(TabName.Calories) }, outline = true)
        } else if (calories.hasProfile && (calories.isLoaded(today) || foods.isNotEmpty())) {
            FillsOnce(TabName.Home, foods.isNotEmpty()) { KcalNumbers(foods, calories.target) }
            val meal = Meal.now(LocalTime.now().hour)
            MainButton(stringResource(R.string.add_food_to, stringResource(meal.title)), true, { add(meal) }, outline = true)
            if (calories.target == null) QuietButton(stringResource(R.string.set_target), Modifier.align(Alignment.CenterHorizontally), quiet = true) {
                calories.skipTarget(false)
                member.go(TabName.Calories)
            }
        } else if (failed) {
            Text(stringResource(R.string.calories_failed), color = colours.quiet, style = archivo(14))
            PillButton(stringResource(R.string.try_again), { tries++ })
        } else {
            val loading = stringResource(R.string.loading)
            Row(Modifier.clearAndSetSemantics { contentDescription = loading }, Arrangement.spacedBy(20.dp), Alignment.CenterVertically) {
                Box(Modifier.size(124.dp).background(colours.muted, CircleShape))
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Grey(32.dp, radius = 8.dp)
                    Grey(14.dp)
                    Grey(14.dp)
                }
            }
        }
    }
}

class Macro(val name: Int, val have: Double, val goal: Int, val colour: Color)

// What was eaten, or is left to eat, with the macros
@Composable
fun KcalNumbers(foods: List<Food>, target: Targets?) {
    val eaten = foods.total { it.kcal }
    val left = target?.let { it.kcal - eaten }
    val macros = listOf(
        Macro(R.string.protein, foods.total { it.proteinG }, target?.proteinG ?: 0, colours.plates[1]), Macro(R.string.carbs, foods.total { it.carbsG }, target?.carbsG ?: 0, colours.plates[2]),
        Macro(R.string.fat, foods.total { it.fatG }, target?.fatG ?: 0, colours.plates[3]),
    )

    @Composable
    fun head() = CapText(1.2f) {
        Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(6.dp)) {
            Text(whole(left?.let(::abs) ?: eaten), Modifier.alignByBaseline(), colours.ink, maxLines = 1, softWrap = false, style = archivo(36, 700, 75f).figures())
            Text(stringResource(if (left == null) R.string.kcal_eaten else if (left < 0) R.string.kcal_over else R.string.kcal_left), Modifier.alignByBaseline(), colours.quiet, maxLines = 1, style = archivo(16))
        }
    }

    if (target == null) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        head()
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            macros.forEach {
                Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(2.dp)) {
                    Text(stringResource(it.name), color = it.colour, style = archivo(13, 600))
                    Text(stringResource(R.string.g_count, whole(it.have)), color = colours.ink, maxLines = 1, style = archivo(18, 700).figures())
                }
            }
        }
    } else {
        @Composable
        fun lines(modifier: Modifier) = Column(modifier, Arrangement.spacedBy(4.dp)) {
            head()
            macros.forEach { MacroLine(it) }
        }
        // Side by side, or under each other in the largest text sizes
        if (LocalDensity.current.fontScale > 1.4f) Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Rings(macros)
            lines(Modifier)
        } else Row(horizontalArrangement = Arrangement.spacedBy(20.dp), verticalAlignment = Alignment.CenterVertically) {
            Rings(macros)
            lines(Modifier.weight(1f))
        }
    }
}

@Composable
fun MacroLine(macro: Macro) = Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}) {
    Text(stringResource(macro.name), Modifier.weight(1f), macro.colour, maxLines = 1, style = archivo(15, 600))
    val have = whole(macro.have)
    val line = stringResource(R.string.of_g, have, macro.goal)
    val ink = colours.ink
    Text(buildAnnotatedString {
        append(line)
        line.indexOf(have).let { addStyle(SpanStyle(ink), it, it + have.length) }
    }, color = colours.quiet, maxLines = 1, style = archivo(15).figures())
}

@Composable
fun Rings(macros: List<Macro>, width: Dp = 124.dp) {
    val track = colours.muted
    val filled = LocalFilled.current
    Canvas(Modifier.size(width)) {
        val dp = size.width / 124 // drawn 124 wide
        val line = 9 * dp
        macros.forEachIndexed { i, macro ->
            val inset = (5.5f + 12 * i) * dp
            val at = Offset(inset, inset)
            val box = Size(size.width - 2 * inset, size.height - 2 * inset)
            val part = if (macro.goal == 0) 0f else min(1f, (macro.have / macro.goal).toFloat())
            drawArc(track, 0f, 360f, false, at, box, style = Stroke(line))
            if (part > 0) drawArc(macro.colour, -90f, 360 * part * filled(), false, at, box, style = Stroke(line, cap = StrokeCap.Round))
        }
    }
}

// The last 7 days

@Composable
private fun WeekCard() {
    val member = LocalMember.current
    val workouts = member.workouts
    val week = Week.totals(workouts.history.orEmpty())
    val trained = workouts.muscles.orEmpty().filter { it.sets > 0 }.sortedByDescending { it.sets }
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Heading(stringResource(R.string.last_7_days), 22)
            Text(stringResource(if (week.workouts == 0) R.string.no_workouts_7_days else R.string.redder), color = colours.quiet, style = archivo(13))
        }
        if (week.workouts > 0) {
            val said = stringResource(R.string.sets_for_muscles, trained.joinToString { "${named(it.muscle)} ${plain(it.sets)}" })
            BodyMap(trained.associate { it.muscle to Week.shade(it.sets) }, Modifier.semantics { contentDescription = said })
            HorizontalDivider(color = colours.cardEdge)
            Figures(week.figures())
        }
        MainButton(stringResource(R.string.see_progress), true, { member.open(AppPage.Progress) }, outline = true)
    }
}

@Composable
fun Week.Totals.figures() = listOf(
    stringResource(R.string.workouts) to "$workouts", stringResource(R.string.sets_label) to "$sets", stringResource(R.string.time_taken) to if (seconds > 0) length(seconds) else "–",
)

// Front and back, each muscle as red as `shades` says (0 to 1). The website's outlines (gym-web/src/musclemap.jsx):
// one half of each, drawn again mirrored. height: of the figures with the names under them. cut: the lines between them,
// the colour of the card behind. A tap gives the muscle under it, and the picked one has a line round it
@Composable
fun BodyMap(
    shades: Map<String, Float>, modifier: Modifier = Modifier, height: Int = 264, labels: Boolean = false, cut: Color = colours.card, picked: String? = null,
    onTap: ((String) -> Unit)? = null,
) = CapText(1f) {
    val training = Training.of(LocalContext.current)
    val (muted, ink, quiet) = listOf(colours.muted, colours.ink, colours.quiet)
    val names = listOf(stringResource(R.string.front), stringResource(R.string.back_of_body))
    val measurer = rememberTextMeasurer()
    val small = archivo(13, 500)
    val tapped by rememberUpdatedState(onTap)
    val sides = listOf(training.front to -36, training.back to 114)
    Canvas(modifier.fillMaxWidth().height((if (labels) height else height - 20).dp).then(
        if (onTap == null) Modifier else Modifier.pointerInput(height) {
            detectTapGestures { tap ->
                val scale = height / 332f * density
                val x = (tap.x - (size.width - 278 * scale) / 2) / scale
                val hit = sides.firstNotNullOfOrNull { (muscles, dx) ->
                    muscles.entries.find { (_, shapes) -> shapes.any { it.holds(x - dx, tap.y / scale) || it.holds(200 - (x - dx), tap.y / scale) } }?.key
                }
                if (hit != null) tapped?.invoke(hit)
            }
        },
    )) {
        val scale = height / 332f * density
        val line = Stroke(1.6f * scale, join = StrokeJoin.Round)
        fun shape(points: List<Double>, dx: Int, fill: Color?, sheen: Boolean, edge: Color = cut) {
            for (mirrored in listOf(false, true)) {
                val path = Path()
                points.chunked(2).forEachIndexed { i, (x, y) ->
                    val at = Offset((dx + (if (mirrored) 200 - x else x)).toFloat() * scale + (size.width - 278 * scale) / 2, y.toFloat() * scale)
                    if (i == 0) path.moveTo(at.x, at.y) else path.lineTo(at.x, at.y)
                }
                path.close()
                if (fill != null) drawPath(path, fill)
                // Light from the top left, so each muscle reads as rounded, not flat
                if (sheen) path.getBounds().let { box ->
                    drawPath(path, Brush.linearGradient(
                        0f to Color.White.copy(alpha = 0.16f), 0.45f to Color.White.copy(alpha = 0.03f), 1f to Color.Black.copy(alpha = 0.22f),
                        start = box.topLeft, end = Offset(box.left + box.width * 0.35f, box.bottom),
                    ))
                }
                drawPath(path, edge, style = line)
            }
        }
        sides.forEachIndexed { side, (muscles, dx) ->
            training.figure.forEach { shape(it, dx, muted, false) }
            muscles.forEach { (muscle, list) -> list.forEach { shape(it, dx, lerp(muted, plateRed, shades[muscle] ?: 0f), true) } }
            muscles[picked].orEmpty().forEach { shape(it, dx, null, false, ink) }
            if (labels) measurer.measure(names[side], small).let {
                drawText(it, quiet, Offset((dx + 100) * scale + (size.width - 278 * scale) / 2 - it.size.width / 2, 322 * scale - it.size.height / 2))
            }
        }
    }
}

// Whether a point is inside an outline (x, y, x, y): a line from it to the side crosses the edge an odd number of times
fun List<Double>.holds(x: Float, y: Float): Boolean {
    val corners = chunked(2)
    return corners.indices.count { i ->
        val (ax, ay) = corners[i]
        val (bx, by) = corners[(i + 1) % corners.size]
        (ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax
    } % 2 == 1
}
