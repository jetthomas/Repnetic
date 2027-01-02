package com.jetthomas.repnetic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.LocalDate
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

private enum class ClientPart(val title: Int) { Overview(R.string.overview), Routines(R.string.routines), Targets(R.string.targets) }

// Its words level with the page, and close to the title under it
private val backPlace = Modifier.offset(x = (-12).dp, y = (-8).dp).layout { button, room ->
    val placed = button.measure(room)
    layout(placed.width, placed.height - 16.dp.roundToPx()) { placed.place(0, 0) }
}

// One client, for their PT: what they logged, to look at, and their routines and targets, to change. id: the link's
@Composable
fun ClientPage(id: Int, back: () -> Unit) {
    val coaching = LocalMember.current.coaching
    val scope = rememberCoroutineScope()
    val file = coaching.file(id)
    val client = coaching.clients?.find { it.id == id && it.isActive }
    var part by rememberSaveable { mutableStateOf(ClientPart.Overview) }
    var chatting by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<ApiError?>(null) }
    suspend fun load() {
        failed = try {
            coaching.loadClients()
            null
        } catch (e: ApiError) {
            e
        }
    }
    LaunchedEffect(file.gone) { if (file.gone || coaching.clients == null) load() }

    Page {
        QuietButton(stringResource(R.string.back_to_clients), backPlace, quiet = true, onClick = back)
        if (client != null && !file.gone) {
            val first = firstName(client.name.orEmpty())
            ClientHead(client) { chatting = true }
            Segmented(ClientPart.entries.map { it to stringResource(it.title) }, part) { part = it }
            when (part) {
                ClientPart.Overview -> ClientOverview(id, file, first)
                ClientPart.Routines -> ClientRoutines(file, first)
                ClientPart.Targets -> ClientTargets(file, first)
            }
        } else if (coaching.clients == null) {
            failed?.let { LoadFailed(it.text(), ::load) } ?: Loading()
        } else {
            Heading(stringResource(R.string.client_not_found), 32)
            Text(stringResource(R.string.client_gone), Modifier.panel().padding(20.dp), colours.ink, style = archivo(16))
        }
    }
    if (chatting && client != null) ChatSheet(id, client.name.orEmpty()) {
        chatting = false
        scope.launch { load() }
    }
}

@Composable
private fun ClientHead(client: Client, chat: () -> Unit) {
    val new = LocalMember.current.coaching.unreadIn(client.id)

    @Composable
    fun words(modifier: Modifier) = Column(modifier, Arrangement.spacedBy(4.dp)) {
        About(stringResource(R.string.client_since, dayOf(client.since).short))
        Heading(client.name.orEmpty(), 32)
    }

    @Composable
    fun button() {
        val messages = stringResource(R.string.messages)
        val said = if (new > 0) "$messages, ${stringResource(R.string.count_new, countText(new))}" else messages
        PillButton(messages, chat, Modifier.semantics { contentDescription = said }, end = { CountBadge(new, Modifier.padding(start = 8.dp)) })
    }
    // Side by side, or under each other in the largest text sizes
    if (LocalDensity.current.fontScale > 1.4f) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        words(Modifier)
        button()
    } else Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Bottom) {
        words(Modifier.weight(1f))
        button()
    }
}

@Composable
private fun Loading() {
    val loading = stringResource(R.string.loading)
    Column(Modifier.clearAndSetSemantics { contentDescription = loading }, Arrangement.spacedBy(12.dp)) { repeat(4) { Grey(20.dp) } }
}

// A card of something loaded: its title, and what stands in for it until it's here or when it can't be. button: at the
// end of its title
@Composable
private fun LoadedCard(title: Int, ready: Boolean, load: suspend () -> Unit, hero: Boolean = false, button: @Composable () -> Unit = {}, content: @Composable ColumnScope.() -> Unit) {
    var failed by remember { mutableStateOf<ApiError?>(null) }
    suspend fun run() {
        failed = null
        try {
            load()
        } catch (e: ApiError) {
            failed = e
        }
    }
    LaunchedEffect(Unit) { run() }
    Column((if (hero) Modifier.hero() else Modifier.panel()).padding(20.dp), Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Heading(stringResource(title), 22, Modifier.weight(1f))
            button()
        }
        if (ready) content() else failed?.let { LoadFailed(it.text(), ::run) } ?: Loading()
    }
}

// What they logged

@Composable
private fun ClientOverview(id: Int, file: ClientFile, first: String) {
    val member = LocalMember.current
    val older = remember { Saving(member.coaching::launch) }
    var all by rememberSaveable { mutableStateOf(false) } // every workout loaded, not only the latest 3
    LoadedCard(R.string.workouts, file.workouts != null, file::loadWorkouts, hero = true) {
        val list = file.workouts.orEmpty()
        if (list.isEmpty()) About(stringResource(R.string.no_client_workouts, first)) else {
            About(stringResource(R.string.last_7_days), Modifier.offset(y = (-8).dp))
            Figures(Week.totals(list).figures())
            Column { (if (all) list else list.take(3)).forEach { w -> PastRow(w) { member.openClient(id, w.id) } } }
            older.error?.let { WrongText(it.text(), 14) }
            if (all && file.hasMore) MainButton(stringResource(R.string.show_older), !older.busy, { older.run { file.loadOlder() } }, outline = true)
            if (list.size > 3) MainButton(stringResource(if (all) R.string.show_fewer else R.string.show_all), true, { all = !all }, outline = true)
        }
    }
    ClientFood(file)
    LoadedCard(R.string.body_weight_title, file.weights != null, file::loadWeights) {
        val weights = file.weights.orEmpty()
        if (weights.size > 1) WeightTrend(weights, null, member.settings.unit) else About(stringResource(R.string.needs_two_weigh_ins))
    }
}

@Composable
private fun ClientFood(file: ClientFile) {
    var today by remember { mutableStateOf(LocalDate.now()) }
    var picked by rememberSaveable { mutableStateOf<LocalDate?>(null) } // null: today, whatever day that becomes
    var open by rememberSaveable { mutableStateOf(false) } // the foods themselves show
    var failed by remember { mutableStateOf<ApiError?>(null) }
    val day = picked ?: today
    val entries = file.foods["$day"]
    LifecycleResumeEffect(Unit) {
        today = LocalDate.now()
        onPauseOrDispose {}
    }
    suspend fun load() {
        failed = null
        try {
            file.loadDay("$day")
        } catch (e: ApiError) {
            failed = e
        }
    }
    LaunchedEffect(day) { load() }
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                Heading(stringResource(R.string.food), 22)
                About(if (day == today) stringResource(R.string.today) else day.withWeekday)
            }
            val before = stringResource(R.string.previous_day)
            val after = stringResource(R.string.next_day)
            PillButton(stringResource(R.string.prev), { picked = day.minusDays(1) }, Modifier.semantics { contentDescription = before })
            PillButton(stringResource(R.string.next), { picked = day.plusDays(1).takeIf { it != today } }, Modifier.semantics { contentDescription = after }, enabled = day != today)
        }
        if (entries != null && file.knowsTargets) {
            if (entries.isEmpty()) About(stringResource(R.string.no_client_food)) else {
                // No target when it's an estimate from their own answers: those are private
                KcalNumbers(entries.map { it.food }, file.targets?.let(Targets::of))
                MainButton(stringResource(if (open) R.string.hide_food else R.string.show_food), true, { open = !open }, outline = true)
                if (open) Meal.entries.forEach { meal -> EatenMeal(meal, entries.filter { it.meal == meal }.map { it.food }) }
            }
        } else failed?.let { LoadFailed(it.text(), ::load) } ?: Loading()
    }
}

@Composable
private fun EatenMeal(meal: Meal, foods: List<Food>) {
    if (foods.isEmpty()) return
    Column {
        HorizontalDivider(Modifier.padding(bottom = 12.dp), color = colours.cardEdge)
        Heading(stringResource(meal.title), 16, weight = 600, width = 100f)
        Text(stringResource(R.string.kcal_count, whole(foods.total { it.kcal })), Modifier.padding(top = 4.dp, bottom = 2.dp), colours.quiet, style = archivo(13))
        foods.forEach { food ->
            Row(Modifier.semantics(mergeDescendants = true) {}.padding(vertical = 6.dp), Arrangement.spacedBy(12.dp)) {
                Text(food.name, Modifier.weight(1f).alignByBaseline(), colours.ink, style = archivo(15))
                Text(whole(food.kcal), Modifier.alignByBaseline(), colours.quiet, style = archivo(15).figures())
            }
        }
    }
}

// One of their workouts, only to look at
@Composable
fun ClientWorkout(client: Int, id: Int, back: () -> Unit) {
    val member = LocalMember.current
    val file = member.coaching.file(client)
    val unit = member.settings.unit
    val name = member.coaching.clients?.find { it.id == client }?.name.orEmpty()
    var workout by remember { mutableStateOf<WorkoutDetail?>(null) }
    var failed by remember { mutableStateOf<ApiError?>(null) }
    suspend fun load() {
        failed = null
        try {
            workout = file.workout(id)
        } catch (e: ApiError) {
            failed = e
        }
    }
    LaunchedEffect(id) { load() }
    LaunchedEffect(file.gone) { if (file.gone) back() } // the client's page says so
    Page {
        QuietButton(stringResource(R.string.back_to, firstName(name)), backPlace, quiet = true, onClick = back)
        val now = workout
        if (now != null) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                About(dayOf(now.date).text("EEEEdMMMM"))
                Heading(now.name, 32)
            }
            Figures(now.figures(unit))
            if (!now.notes.isNullOrEmpty()) Text(now.notes, Modifier.panel().padding(20.dp), colours.ink, style = archivo(15))
            now.exercises.forEachIndexed { i, exercise -> DoneExercise(exercise, i == now.exercises.lastIndex, unit) }
        } else failed?.let { LoadFailed(it.text(), ::load) } ?: run {
            val loading = stringResource(R.string.loading)
            Column(Modifier.clearAndSetSemantics { contentDescription = loading }, Arrangement.spacedBy(16.dp)) {
                Grey(32.dp, Modifier.width(180.dp))
                Grey(48.dp)
                Grey(160.dp, radius = 16.dp)
            }
        }
    }
}

@Composable
private fun DoneExercise(exercise: WorkoutDetail.Exercise, isLast: Boolean, unit: WeightUnit) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(8.dp)) {
        Heading(exercise.name, 20)
        Column {
            exercise.sets.forEachIndexed { i, set ->
                HorizontalDivider(color = colours.cardEdge)
                // Warm-ups and the like by their letter, the rest counted
                Box(Modifier.fillMaxWidth().heightIn(min = 40.dp), Alignment.CenterStart) {
                    PastSet(set.type?.letter ?: "${exercise.sets.take(i + 1).count { it.type == null }}", set, unit, room = 32.dp)
                }
            }
        }
        if (!exercise.notes.isNullOrEmpty()) About(exercise.notes)
    }
    if (exercise.supersetWithNext && !isLast) Text(stringResource(R.string.superset_below), Modifier.padding(horizontal = 20.dp), colours.ink, style = archivo(13, 600))
}

// Their routines

@Composable
private fun ClientRoutines(file: ClientFile, first: String) {
    var editing by remember { mutableStateOf<Routine?>(null) }
    var adding by remember { mutableStateOf(false) }
    var saved by remember { mutableStateOf(false) }
    LoadedCard(R.string.routines, file.routines != null, file::loadRoutines, hero = true, button = {
        PillButton(stringResource(R.string.new_routine), {
            saved = false
            adding = true
        }, enabled = file.routines != null)
    }) {
        About(stringResource(R.string.starts_these, first), Modifier.offset(y = (-4).dp))
        if (saved) RightText(stringResource(R.string.routine_saved_for, first))
        val routines = file.routines.orEmpty()
        if (routines.isEmpty()) About(stringResource(R.string.no_client_routines, first))
        Column {
            routines.forEach { routine ->
                HorizontalDivider(color = colours.cardEdge)
                Row(Modifier.heightIn(min = 72.dp).padding(vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
                        Text(routine.name, color = colours.ink, style = archivo(16, 600))
                        Text(routine.exercises.joinToString { it.name }, color = colours.quiet, style = archivo(13))
                        if (routine.fromPt) Text(stringResource(R.string.from_you), color = colours.quiet, style = archivo(13))
                    }
                    val label = stringResource(R.string.edit_named, routine.name)
                    PillButton(stringResource(R.string.edit), {
                        saved = false
                        editing = routine
                    }, Modifier.semantics { contentDescription = label })
                }
            }
        }
    }
    if (adding || editing != null) RoutineEditor(editing, {
        adding = false
        editing = null
    }, ForClient(first, { routine, id ->
        file.save(routine, id)
        saved = true
    }, file::deleteRoutine))
}

// Their calorie target. The API never sends their own answers (age, height, activity), so an estimate made from them
// can't show here

@Composable
private fun ClientTargets(file: ClientFile, first: String) {
    val unit = LocalMember.current.settings.unit
    var opened by remember { mutableStateOf<TargetAnswers?>(null) } // filled once it has loaded: one from an old answer could undo what they changed since
    LoadedCard(R.string.calorie_targets, opened != null, {
        coroutineScope {
            val weights = async { fails(file::loadWeights) }
            file.loadTargets()
            val _ = weights.await()
        }
        opened = TargetAnswers(file.targets, unit)
    }, hero = true) { opened?.let { TargetBoxes(file, first, it) } }
}

@Composable
private fun ColumnScope.TargetBoxes(file: ClientFile, first: String, opened: TargetAnswers) {
    val coaching = LocalMember.current.coaching
    val saving = remember { Saving(coaching::launch) }
    var answers by remember { mutableStateOf(opened) }
    var saved by remember { mutableStateOf(false) }
    val targets = Profile(
        answers.goal ?: Profile.Goal.Maintain, kcalTarget = answers.kcal.toIntOrNull(), proteinTargetG = answers.protein.toIntOrNull(), carbsTargetG = answers.carbs.toIntOrNull(),
        fatTargetG = answers.fat.toIntOrNull(),
    )
    LaunchedEffect(targets) { if (targets != file.targets) saved = false }
    val target = Targets.of(targets)
    val macros = targets.ownMacros.size
    val some = macros in 1..2
    val bad = macros == 3 && (target?.kcal ?: 0).toDouble() !in Targets.own
    val badBoxes = answers.kcalCheck.error != null || answers.macros.any { TargetAnswers.gramsCheck(it).error != null }

    About(stringResource(R.string.client_targets_about, first), Modifier.offset(y = (-4).dp))
    Labelled(R.string.goal) { Segmented(Profile.Goal.entries.map { it to stringResource(it.title) }, answers.goal ?: Profile.Goal.Maintain) { answers = answers.copy(goal = it) } }
    FormBox(stringResource(R.string.daily_calories), answers.kcal, BoxKind.Digits(5), answers.kcalCheck) { answers = answers.copy(kcal = it) }
    Labelled(R.string.or_set_macros) {
        @Composable
        fun box(label: Int, text: String, modifier: Modifier, set: (String) -> TargetAnswers) =
            FormBox(stringResource(label), text, BoxKind.Digits(4), TargetAnswers.gramsCheck(text), modifier) { answers = set(it) }

        @Composable
        fun boxes(each: Modifier) {
            box(R.string.protein_g, answers.protein, each) { answers.copy(protein = it) }
            box(R.string.carbs_g, answers.carbs, each) { answers.copy(carbs = it) }
            box(R.string.fat_g, answers.fat, each) { answers.copy(fat = it) }
        }
        if (LocalDensity.current.fontScale > 1.4f) Column(verticalArrangement = Arrangement.spacedBy(16.dp)) { boxes(Modifier) }
        else Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { boxes(Modifier.weight(1f).alignBoxes(this)) }
    }
    Column(Modifier.group().padding(16.dp), Arrangement.spacedBy(4.dp)) {
        if (some) About(stringResource(R.string.some_macros))
        else if (bad) WrongText(stringResource(R.string.client_macros_wrong), 14)
        else if (!badBoxes && target != null) {
            About(stringResource(R.string.target_of, first))
            Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(8.dp)) {
                Text(whole(target.kcal), Modifier.alignByBaseline(), colours.ink, style = archivo(30, 700, 75f).figures())
                About(stringResource(R.string.kcal_a_day), Modifier.alignByBaseline())
            }
            About(stringResource(if (macros == 3) R.string.from_client_macros else R.string.your_number))
        } else if (!badBoxes) About(stringResource(R.string.own_estimate, first))
        file.weights?.let { weights ->
            val last = weights.lastOrNull()
            if (last == null) About(stringResource(R.string.no_weigh_ins)) else {
                val weight = plain(answers.unit.fromKg(last.kg))
                val day = LocalDate.parse(last.date)
                About(if (day == LocalDate.now()) stringResource(R.string.latest_weight_today, weight, answers.unit.name) else stringResource(R.string.latest_weight, weight, answers.unit.name, day.withWeekday))
            }
        }
    }
    if (saved) RightText(stringResource(R.string.targets_saved_for, first))
    saving.error?.let { WrongText(it.text(), 14) }
    MainButton(stringResource(if (saving.busy) R.string.saving else R.string.save), !saving.busy && !some && !bad && !badBoxes, {
        saved = false
        saving.run {
            file.save(targets)
            saved = true
        }
    })
}
