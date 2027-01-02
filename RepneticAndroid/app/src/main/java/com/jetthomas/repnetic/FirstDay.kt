package com.jetthomas.repnetic

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.error
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.launch

private val aimAbout = mapOf("muscle" to R.string.aim_muscle, "strength" to R.string.aim_strength, "fat" to R.string.aim_fat)
private val eats = mapOf("muscle" to Profile.Goal.LeanBulk, "strength" to Profile.Goal.Maintain, "fat" to Profile.Goal.Lose)
private val activityFor = mapOf("2" to 2, "3" to 3, "4" to 3, "5-6" to 4) // days a week -> the level that covers them

private sealed interface Eating {
    data object Answers : Eating
    data class Own(val profile: Profile) : Eating
    data object None : Eating
}

// A new member's first visit, in place of an empty Home: a goal and how they train make a ready-made plan, and a few
// answers a calorie target. Nothing is saved until the last step
@Composable
fun FirstDay(done: () -> Unit) {
    val member = LocalMember.current
    val (workouts, calories) = member.workouts to member.calories
    val training = Training.of(LocalContext.current)
    val keys = LocalFocusManager.current
    val scroll = rememberScrollState()
    var step by remember { mutableIntStateOf(1) }
    var goal by remember { mutableStateOf<String?>(null) }
    var days by remember { mutableStateOf("3") }
    var equipment by remember { mutableStateOf("gym") }
    var answers by remember { mutableStateOf(TargetAnswers(calories.profile, member.settings.unit)) }
    var food by remember { mutableStateOf<Eating>(Eating.Answers) }
    var added by remember { mutableStateOf(emptySet<String>()) } // already in when a later one failed: trying again adds only the rest
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val chosen = training.goals.first { it.id == (goal ?: "muscle") } // skipped: the usual sets and reps
    val week = training.days.first { it.id == days }
    val split = week.splits[0] // where two fit, the first: Ready-made plans has them all
    val plan = remember(chosen, split, equipment, workouts.library) { training.plan(chosen.id, split.id, equipment, workouts.library) }
    val fromAnswers = answers.profile.copy(
        goal = eats[goal] ?: Profile.Goal.Maintain, // skipped: neither more food nor less
        activity = activityFor[days], kcalTarget = null, proteinTargetG = null, carbsTargetG = null, fatTargetG = null,
    )
    val profile = when (val now = food) {
        Eating.Answers -> fromAnswers
        is Eating.Own -> now.profile
        Eating.None -> null
    }
    val canGoOn = when (step) {
        1 -> goal != null
        2 -> true
        3 -> answers.weight.isNotEmpty() && answers.height.isNotEmpty() && answers.hasRightAbout && Targets.of(fromAnswers) != null
        else -> plan.isNotEmpty()
    }
    LaunchedEffect(workouts) {
        try {
            workouts.loadLibrary()
        } catch (_: ApiError) {
        }
    }
    LaunchedEffect(step) { scroll.scrollTo(0) }

    fun go(to: Int) {
        error = null
        keys.clearFocus()
        step = to
    }
    BackHandler(step > 1 && !saving) { go(step - 1) }

    // On without an answer: the plan then goes by the usual one
    fun skip() {
        if (step == 1) goal = null else {
            days = "3"
            equipment = "gym"
        }
        go(step + 1)
    }

    fun save() {
        saving = true
        error = null
        workouts.launch({ error = it }) {
            try {
                if (profile == null) calories.skipTarget(true) else calories.saveFirst(profile, answers.opened, answers.weighedIn && profile.weightKg != null)
                workouts.addRoutines(plan.filter { it.name !in added }, member.settings.unit) { added = added + it.name }
                done()
            } finally {
                saving = false
            }
        }
    }

    Column(
        Modifier.fillMaxSize().background(colours.page).safeDrawingPadding().verticalScroll(scroll).padding(16.dp).wrapContentWidth().widthIn(max = 672.dp).fillMaxWidth(),
        Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.app_name), Modifier.weight(1f), colours.ink, style = archivo(20, 700, 75f))
            QuietButton(stringResource(R.string.later), Modifier.offset(x = 12.dp), !saving, quiet = true, onClick = done)
        }
        StepBar(step)
        when (step) {
            1 -> {
                Heading(stringResource(R.string.what_to_do), 32)
                Picks(training.goals.map { Pick(it.name, stringResource(aimAbout.getValue(it.id)), goal == it.id) }) { goal = training.goals[it].id }
            }
            2 -> {
                Heading(stringResource(R.string.how_train), 32)
                Labelled(R.string.days_a_week) { Segmented(training.days.map { it.id to it.id.replace("-", "–") }, days) { days = it } }
                Labelled(R.string.where) { Segmented(training.equipment.map { it.id to named(it.name) }, equipment) { equipment = it } }
                Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(4.dp)) {
                    Heading(named(split.name), 22)
                    Text(plan.joinToString { it.name }, color = colours.quiet, style = archivo(14))
                }
            }
            3 -> {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Heading(stringResource(R.string.about_you), 32)
                    Text(stringResource(R.string.for_target), color = colours.quiet, style = archivo(14))
                }
                AboutBoxes(answers, asksAge = false) { answers = it }
            }
            else -> Ready(named(split.name), stringResource(R.string.plan_line, week.name, range(chosen, 0), range(chosen, 1)), plan, profile, food)
        }
        error?.let { WrongText(it.text(), 14) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (step > 1) Box(Modifier.widthIn(max = 104.dp)) { MainButton(stringResource(R.string.back), !saving, { go(step - 1) }, outline = true) }
            Box(Modifier.weight(1f)) {
                MainButton(stringResource(if (step < 4) R.string.next_step else if (saving) R.string.saving else R.string.start_plan), !saving && canGoOn, {
                    if (step == 3) food = Eating.Answers
                    if (step < 4) go(step + 1) else save()
                })
            }
        }
        if (step == 3) TargetChoices(if (answers.weight.isEmpty()) fromAnswers.copy(weightKg = null) else fromAnswers, {
            food = Eating.Own(it)
            go(4)
        }) {
            food = Eating.None
            go(4)
        }
        if (step < 3) QuietButton(stringResource(R.string.skip_step), Modifier.align(Alignment.CenterHorizontally).offset(y = (-8).dp), quiet = true, onClick = ::skip)
        if (step == 4) Text(stringResource(R.string.can_change_later), Modifier.fillMaxWidth(), colours.quiet, textAlign = TextAlign.Center, style = archivo(13))
    }
}

// "3 to 4", from what the big lifts and the others get: sets (0) or reps (1)
@Composable
private fun range(goal: Training.Goal, i: Int): String {
    val (a, b) = goal.main[i] to goal.other[i]
    return if (a == b) "$a" else stringResource(R.string.a_to_b, min(a, b), max(a, b))
}

@Composable
private fun Ready(split: String, about: String, plan: List<PlannedRoutine>, profile: Profile?, food: Eating) {
    Heading(stringResource(R.string.plan_ready), 32)
    Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(14.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Heading(split, 22)
            Text(about, color = colours.quiet, style = archivo(14))
        }
        plan.forEach { routine ->
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(routine.name, color = colours.ink, style = archivo(15, 600))
                Text(routine.rows.joinToString { it.name }, color = colours.quiet, style = archivo(13))
            }
        }
        if (plan.isEmpty()) Busy()
    }
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(12.dp)) {
        Heading(stringResource(R.string.calories), 22)
        val target = profile?.let { Targets.of(it) }
        if (target == null) Text(stringResource(R.string.no_target_about), color = colours.quiet, style = archivo(14)) else {
            TargetNumbers(target)
            target.raised?.let { TargetNote(it) }
            Text(stringResource(if (food == Eating.Answers) R.string.estimate_only else R.string.from_own), color = colours.quiet, style = archivo(13))
        }
    }
}
