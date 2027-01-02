package com.jetthomas.repnetic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

// The boxes of the set-up steps and of the form that changes the target
data class TargetAnswers(
    val opened: Profile?, val unit: WeightUnit, val goal: Profile.Goal?, val weight: String, val height: String, val birth: BirthDate,
    val sex: Profile.Sex?, val activity: Int?, val kcal: String, val protein: String, val carbs: String, val fat: String,
) {
    constructor(p: Profile?, unit: WeightUnit) : this(
        p, unit, p?.goal, p?.weightKg?.let { plain(unit.fromKg(it)) }.orEmpty(), p?.heightCm?.let(::plain).orEmpty(), BirthDate.of(p?.birthDate),
        p?.sex, p?.activity, number(p?.kcalTarget), number(p?.proteinTargetG), number(p?.carbsTargetG), number(p?.fatTargetG),
    )

    fun withTargetsOf(p: Profile) =
        copy(goal = p.goal, kcal = number(p.kcalTarget), protein = number(p.proteinTargetG), carbs = number(p.carbsTargetG), fat = number(p.fatTargetG))

    // Only a weight typed here is a weigh-in: left as it was, it's an old one
    val weighedIn get() = weight != opened?.weightKg?.let { plain(unit.fromKg(it)) }.orEmpty()

    val profile get() = Profile(
        goal, birth.date?.toString(), sex, height.toDoubleOrNull(), activity, kcal.toIntOrNull(), protein.toIntOrNull(), carbs.toIntOrNull(), fat.toIntOrNull(),
        // The exact weight while its box is as it was: 80 kg shown as 176.4 lb isn't 80.014
        if (weighedIn) weight.toDoubleOrNull()?.let(unit::toKg) else opened?.weightKg,
    )

    val weightCheck get() = bodyWeightCheck(weight, unit)
    val heightCheck get() = checkNumber(height, 50.0..272.0, R.string.height_wrong)
    val kcalCheck get() = checkNumber(kcal, Targets.own, R.string.target_wrong)
    val macros get() = listOf(protein, carbs, fat)
    val hasRightAbout get() = weightCheck.error == null && heightCheck.error == null && (birth == BirthDate() || birth.error() == null)

    companion object {
        private fun number(n: Int?) = n?.toString().orEmpty()
        fun gramsCheck(text: String) = checkNumber(text, 0.0..1000.0, R.string.grams_1000)
    }
}

fun bodyWeightCheck(text: String, unit: WeightUnit): Check {
    val (least, most) = unit.fromKg(20.0) to unit.fromKg(500.0)
    return checkNumber(text, least..most, R.string.body_weight_wrong, plain(least), if (unit == WeightUnit.kg) "500" else grams(most), unit.name)
}

// asksAge: not on the first visit, straight after signing up with it
@Composable
fun AboutBoxes(answers: TargetAnswers, asksAge: Boolean = true, onChange: (TargetAnswers) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        FormBox(stringResource(R.string.weight_in, answers.unit.name), answers.weight, BoxKind.Decimal, answers.weightCheck, Modifier.weight(1f).alignBoxes(this)) { onChange(answers.copy(weight = it)) }
        FormBox(stringResource(R.string.height_cm), answers.height, BoxKind.Decimal, answers.heightCheck, Modifier.weight(1f).alignBoxes(this)) { onChange(answers.copy(height = it)) }
    }
    val same = answers.birth.date != null && "${answers.birth.date}" == answers.opened?.birthDate
    if (asksAge) BirthDateField(answers.birth, if (same) stringResource(R.string.from_sign_up) else null, optional = true) { onChange(answers.copy(birth = it)) }
    Labelled(R.string.sex) {
        val sexes = listOf(null to R.string.prefer_not_to_say, Profile.Sex.Female to R.string.female, Profile.Sex.Male to R.string.male)
        PickButton(stringResource(R.string.sex), sexes.map { it.first to stringResource(it.second) }, answers.sex, boxed = true) { onChange(answers.copy(sex = it)) }
        Text(stringResource(R.string.sex_why), color = colours.quiet, style = archivo(13))
    }
}

// The calorie target, set up for the first time: a goal, about you, how active, then the number
@Composable
fun TargetSteps(calories: Calories, settings: Settings) {
    var answers by remember { mutableStateOf(TargetAnswers(calories.profile, settings.unit)) }
    var step by remember { mutableIntStateOf(1) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val keys = LocalFocusManager.current
    val estimate = Targets.of(answers.profile.copy(kcalTarget = null))

    fun canGoOn(step: Int) = when (step) {
        1 -> answers.goal != null
        2 -> answers.weight.isNotEmpty() && answers.height.isNotEmpty() && answers.birth.date != null && answers.hasRightAbout
        3 -> answers.activity != null
        else -> estimate != null
    }

    fun go(to: Int) {
        keys.clearFocus()
        step = to
    }

    fun save() {
        saving = true
        error = null
        calories.launch({ error = it }) {
            try {
                calories.saveFirst(answers.profile.copy(kcalTarget = null), answers.opened, answers.weighedIn)
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        StepBar(step)
        when (step) {
            1 -> {
                StepTitle(R.string.whats_your_goal)
                Picks(Profile.Goal.entries.map { Pick(stringResource(it.title), stringResource(it.about), answers.goal == it) }) { answers = answers.copy(goal = Profile.Goal.entries[it]) }
            }
            2 -> {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    StepTitle(R.string.about_you)
                    Text(stringResource(R.string.admins_cant_see), color = colours.quiet, style = archivo(14))
                }
                AboutBoxes(answers) { answers = it }
            }
            3 -> {
                StepTitle(R.string.how_active)
                Picks(Targets.levels.mapIndexed { i, (title, about) -> Pick(stringResource(title), stringResource(about), answers.activity == i + 1) }) { answers = answers.copy(activity = it + 1) }
            }
            else -> {
                StepTitle(R.string.your_target)
                if (estimate != null) {
                    TargetNumbers(estimate)
                    estimate.raised?.let { TargetNote(it) }
                    Text(stringResource(R.string.estimate_only), color = colours.quiet, style = archivo(13))
                }
            }
        }
        error?.let { WrongText(it.text(), 14) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (step > 1) Box(Modifier.weight(1f)) { MainButton(stringResource(R.string.back), true, { go(step - 1) }, outline = true) }
            val text = stringResource(if (step < 4) R.string.next_step else if (saving) R.string.saving else R.string.save)
            Box(Modifier.weight(1f)) { MainButton(text, !saving && canGoOn(step), { if (step < 4) go(step + 1) else save() }) }
        }
    }
    // Their own numbers, saved with whatever they'd answered by then
    TargetChoices(answers.profile, { calories.saveFirst(it, answers.opened, answers.weighedIn && it.weightKg != null) }) { calories.skipTarget(true) }
}

// Under the steps, whichever they're on: a target of their own, or none
@Composable
fun TargetChoices(profile: Profile, save: suspend (Profile) -> Unit, skip: () -> Unit) {
    var typing by remember { mutableStateOf(false) }
    val keys = LocalFocusManager.current
    Column(Modifier.panel()) {
        @Composable
        fun row(title: Int, about: Int, button: Int, action: () -> Unit) = Row(
            Modifier.padding(horizontal = 20.dp, vertical = 16.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
        ) {
            val label = stringResource(title)
            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                Text(label, color = colours.ink, style = archivo(16, 600))
                Text(stringResource(about), color = colours.quiet, style = archivo(13))
            }
            PillButton(stringResource(button), {
                keys.clearFocus()
                action()
            }, Modifier.semantics { contentDescription = label })
        }
        row(R.string.own_target, R.string.own_target_about, R.string.set) { typing = true }
        HorizontalDivider(color = colours.cardEdge)
        row(R.string.skip_target, R.string.skip_target_about, R.string.skip, skip)
    }
    if (typing) OwnTarget(profile, save) { typing = false }
}

// Calories, or all three macros, which then make the calories
@Composable
private fun OwnTarget(profile: Profile, save: suspend (Profile) -> Unit, onClose: () -> Unit) {
    val calories = LocalMember.current.calories
    var kcal by remember { mutableStateOf("") }
    var grams by remember { mutableStateOf(listOf("", "", "")) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val macros = grams.mapNotNull { it.toIntOrNull() }
    val kcalCheck = checkNumber(kcal, Targets.own, R.string.target_wrong)
    val own = profile.copy(
        goal = profile.goal ?: Profile.Goal.Maintain, kcalTarget = if (macros.isEmpty()) kcal.toIntOrNull() else null,
        proteinTargetG = macros.getOrNull(0), carbsTargetG = macros.getOrNull(1), fatTargetG = macros.getOrNull(2),
    )
    val some = macros.size in 1..2
    // null while it isn't a target yet
    val target = if (some || kcal.isEmpty() && macros.isEmpty() || grams.any { TargetAnswers.gramsCheck(it).error != null }) null
    else Targets.of(own)?.takeIf { it.kcal.toDouble() in Targets.own }

    Sheet(onClose, saving) { close ->
        Column(Modifier.imePadding().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 20.dp), Arrangement.spacedBy(16.dp)) {
            SheetTitle(stringResource(R.string.own_target), stringResource(R.string.own_target_how))
            FormBox(stringResource(R.string.daily_calories), kcal, BoxKind.Digits(5), kcalCheck) { kcal = it }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                listOf(R.string.protein_g, R.string.carbs_g, R.string.fat_g).forEachIndexed { i, label ->
                    FormBox(stringResource(label), grams[i], BoxKind.Digits(4), TargetAnswers.gramsCheck(grams[i]), Modifier.weight(1f).alignBoxes(this@Row)) { text ->
                        grams = grams.mapIndexed { k, old -> if (k == i) text else old }
                    }
                }
            }
            // What the numbers so far come to
            when {
                some -> Text(stringResource(R.string.some_macros), color = colours.quiet, style = archivo(13))
                macros.size == 3 && target == null -> WrongText(stringResource(R.string.macros_wrong))
                macros.size == 3 -> Text(stringResource(R.string.macros_come_to, whole(target!!.kcal)), color = colours.quiet, style = archivo(13))
                target != null -> Text(stringResource(R.string.split_for_you, target.proteinG, target.carbsG, target.fatG), color = colours.quiet, style = archivo(13))
                else -> Text(stringResource(R.string.leave_blank), color = colours.quiet, style = archivo(13))
            }
            error?.let { WrongText(it.text(), 14) }
            SideBySide({ MainButton(stringResource(R.string.cancel), !saving, { close {} }, outline = true) }) {
                MainButton(stringResource(if (saving) R.string.saving else R.string.save), !saving && target != null, {
                    saving = true
                    error = null
                    calories.launch({ error = it }) {
                        try {
                            save(own)
                            close {}
                        } finally {
                            saving = false
                        }
                    }
                })
            }
        }
    }
}

@Composable
private fun StepTitle(text: Int) = Text(stringResource(text), Modifier.semantics { heading() }, colours.ink, style = archivo(22, 700))

// Daily calories in big, and the macros under them
@Composable
fun TargetNumbers(target: Targets) = Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
    Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(8.dp)) {
        CapText(1.3f) { Text(whole(target.kcal), Modifier.alignByBaseline(), colours.ink, maxLines = 1, softWrap = false, style = archivo(40, 800).copy(letterSpacing = (-1).sp)) }
        Text(stringResource(R.string.kcal_a_day), Modifier.alignByBaseline(), colours.quiet, style = archivo(16))
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        listOf(R.string.protein to target.proteinG, R.string.carbs to target.carbsG, R.string.fat to target.fatG).forEachIndexed { i, (name, grams) ->
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
                Text(stringResource(name), color = colours.quiet, style = archivo(13))
                Text(stringResource(R.string.g_count, "$grams"), color = colours.plates[i + 1], style = archivo(18, 700))
            }
        }
    }
}

// Why an estimate is higher than their answers came to
@Composable
fun TargetNote(raised: Targets.Raised) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    val (title, body) = when (raised) {
        Targets.Raised.Under18 -> stringResource(R.string.under_18) to stringResource(R.string.under_18_about)
        is Targets.Raised.ToLeast -> stringResource(R.string.target_raised) to stringResource(R.string.target_raised_about, whole(raised.from), whole(raised.least))
    }
    Text(title, color = colours.ink, style = archivo(16, 600))
    Text(body, color = colours.quiet, style = archivo(14))
}

// Their own protein, carbs and fat: in a row, or under each other in the largest text sizes
@Composable
fun MacroBoxes(answers: TargetAnswers, onChange: (TargetAnswers) -> Unit) {
    @Composable
    fun box(label: Int, text: String, modifier: Modifier, set: (String) -> TargetAnswers) =
        FormBox(stringResource(label), text, BoxKind.Digits(4), TargetAnswers.gramsCheck(text), modifier) { onChange(set(it)) }

    @Composable
    fun boxes(each: Modifier) {
        box(R.string.protein_g, answers.protein, each) { answers.copy(protein = it) }
        box(R.string.carbs_g, answers.carbs, each) { answers.copy(carbs = it) }
        box(R.string.fat_g, answers.fat, each) { answers.copy(fat = it) }
    }
    if (LocalDensity.current.fontScale > 1.4f) Column(verticalArrangement = Arrangement.spacedBy(16.dp)) { boxes(Modifier) }
    else Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { boxes(Modifier.weight(1f).alignBoxes(this)) }
}

// Every answer behind the target, to change it. Any can be left blank
@Composable
fun TargetForm(calories: Calories, profile: Profile, settings: Settings, onClose: () -> Unit) {
    var answers by remember { mutableStateOf(TargetAnswers(profile, settings.unit)) }
    var was by remember { mutableStateOf(profile) } // what's in the boxes was set by, to tell if their PT or another device has set others since
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val target = Targets.of(answers.profile)
    val ownMacros = answers.profile.ownMacros.size
    val badMacros = ownMacros == 3 && (target?.kcal ?: 0).toDouble() !in Targets.own
    val isRight = target != null && ownMacros !in 1..2 && !badMacros && answers.hasRightAbout && answers.kcalCheck.error == null &&
        answers.macros.all { TargetAnswers.gramsCheck(it).error == null }

    fun save(close: (() -> Unit) -> Unit) {
        saving = true
        error = null
        calories.launch({ error = it }) {
            try {
                calories.save(answers.profile.let { it.copy(goal = it.goal ?: Profile.Goal.Maintain) }, was, answers.weighedIn)
                close {}
            } catch (e: ApiError) {
                // Someone set others since: theirs go in the boxes, to look at before saving again
                if (e.status == 409) try {
                    calories.loadProfile()
                    calories.profile?.let {
                        was = it
                        answers = answers.withTargetsOf(it)
                    }
                } catch (_: ApiError) {
                }
                throw e
            } finally {
                saving = false
            }
        }
    }

    FormSheet(onClose, saving, foot = { close ->
        error?.let { WrongText(it.text(), 14) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.weight(1f)) { MainButton(stringResource(R.string.cancel), !saving, { close {} }, outline = true) }
            Box(Modifier.weight(1f)) { MainButton(stringResource(if (saving) R.string.saving else R.string.save), !saving && isRight, { save(close) }) }
        }
    }) { close ->
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Heading(stringResource(R.string.your_calorie_target), 22)
            Text(stringResource(R.string.target_about), color = colours.quiet, style = archivo(14))
        }
        Column(Modifier.group().padding(16.dp), Arrangement.spacedBy(8.dp)) {
            when {
                ownMacros in 1..2 -> Text(stringResource(R.string.some_macros), color = colours.quiet, style = archivo(14))
                badMacros -> WrongText(stringResource(R.string.macros_wrong), 14)
                target != null -> {
                    TargetNumbers(target)
                    val from = if (ownMacros == 3) R.string.from_macros else if (answers.kcal.isEmpty()) R.string.from_answers else R.string.from_own
                    Text(stringResource(from), color = colours.quiet, style = archivo(13))
                    target.raised?.let { TargetNote(it) }
                    Text(stringResource(R.string.not_medical), color = colours.quiet, style = archivo(13))
                }
                else -> Text(stringResource(R.string.fill_in_for_estimate), color = colours.quiet, style = archivo(14))
            }
        }
        Labelled(R.string.goal) {
            Segmented(Profile.Goal.entries.map { it to stringResource(it.title) }, answers.goal ?: Profile.Goal.Maintain) { answers = answers.copy(goal = it) }
        }
        AboutBoxes(answers) { answers = it }
        Labelled(R.string.activity_level) {
            val levels = Targets.levels.mapIndexed { i, (title, about) -> i + 1 to "${stringResource(title)}: ${stringResource(about).replaceFirstChar(Char::lowercase)}" }
            PickButton(stringResource(R.string.activity_level), listOf<Pair<Int?, String>>(null to stringResource(R.string.choose)) + levels, answers.activity, boxed = true) {
                answers = answers.copy(activity = it)
            }
        }
        FormBox(stringResource(R.string.own_calories), answers.kcal, BoxKind.Digits(5), answers.kcalCheck) { answers = answers.copy(kcal = it) }
        Labelled(R.string.own_macros) { MacroBoxes(answers) { answers = it } }
        DeleteHealthData(calories) { close {} }
    }
}

// Everything about the member's body and food, after a yes
@Composable
fun ColumnScope.DeleteHealthData(calories: Calories, onDeleted: () -> Unit = {}) {
    val stats = LocalMember.current.stats
    var asking by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    error?.let { WrongText(it.text(), 14) }
    QuietButton(stringResource(R.string.delete_health), Modifier.align(Alignment.CenterHorizontally), !loading) { asking = true }
    if (asking) Confirm(stringResource(R.string.delete_health_title), stringResource(R.string.delete_health_body), stringResource(R.string.delete), {
        loading = true
        error = null
        calories.launch({ error = it }) {
            try {
                calories.deleteHealthData()
                stats.forgetHealthData()
                onDeleted()
            } finally {
                loading = false
            }
        }
    }) { asking = false }
}
