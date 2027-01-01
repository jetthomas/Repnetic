package com.jetthomas.repnetic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.HorizontalAlignmentLine
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.min
import kotlinx.coroutines.launch

// The middle of a box, to line a button beside it up with it whatever is over or under the box
private val BoxMiddle = HorizontalAlignmentLine(::min)
fun Modifier.boxMiddle() = layout { what, limits ->
    val placed = what.measure(limits)
    layout(placed.width, placed.height, mapOf(BoxMiddle to placed.height / 2)) { placed.place(0, 0) }
}
fun Modifier.alignBoxes(row: RowScope) = with(row) { alignBy(BoxMiddle) }

// A box for today's number with its button beside it. logged: today's already, which a new one replaces
@Composable
private fun LogBox(label: String, typed: String, logged: String?, check: Check, tried: Boolean, ready: Boolean, set: (String) -> Unit, log: () -> Unit) {
    val keys = LocalFocusManager.current
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FormBox(label, typed, BoxKind.Decimal, check, Modifier.weight(1f).alignBoxes(this), Modifier.boxMiddle(), logged.orEmpty(), tried, set)
        PillButton(stringResource(if (logged == null) R.string.log else R.string.update), {
            keys.clearFocus() // so the new number in the list is in sight
            log()
        }, Modifier.alignBoxes(this).boxMiddle().widthIn(min = 92.dp), enabled = ready && typed.isNotEmpty() && check.error == null)
    }
}

@Composable
private fun Removable(name: String, sub: String, value: String, label: String, enabled: Boolean, remove: () -> Unit) {
    HorizontalDivider(color = colours.cardEdge)
    Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(vertical = 6.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(name, color = colours.ink, style = archivo(16, 600))
            Text(sub, color = colours.quiet, style = archivo(13))
        }
        if (value.isNotEmpty()) Text(value, color = colours.ink, style = archivo(16, 600).figures())
        RedButton(stringResource(R.string.remove), Modifier.offset(x = 12.dp).semantics { contentDescription = label }, enabled, remove)
    }
}

// Takes something away: reads as a line of red text
@Composable
fun RedButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) =
    TextButton(onClick, modifier.heightIn(min = 48.dp), enabled) { Text(text, color = colours.wrong, style = archivo(15)) }

// Saves in the background, then asks the server for the list again. The list changes on screen at once
class Saving(private val launch: (onError: (ApiError) -> Unit, work: suspend () -> Unit) -> Unit) {
    var busy by mutableStateOf(false)
    var error by mutableStateOf<ApiError?>(null)

    fun run(failed: () -> Unit = {}, reload: suspend () -> Unit = {}, save: suspend () -> Unit) {
        busy = true
        error = null
        launch({
            error = it
            failed()
        }) {
            try {
                save()
                val _ = fails(reload)
            } finally {
                busy = false
            }
        }
    }
}

@Composable
fun rememberSaving(): Saving {
    val calories = LocalMember.current.calories
    return remember { Saving(calories::launch) }
}

// Today's weigh-in, the goal, and the trend of the last 90
@Composable
fun WeightSheet(onClose: () -> Unit) {
    val member = LocalMember.current
    val stats = member.stats
    val unit = member.settings.unit
    val buzz = LocalHapticFeedback.current
    val saving = rememberSaving()
    var typed by rememberSaveable { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    var all by rememberSaveable { mutableStateOf(false) }
    var removing by remember { mutableStateOf<WeighIn?>(null) }
    LaunchedEffect(stats) {
        launch { val _ = fails(stats::loadGoal) } // the sheet works without it
        try {
            stats.loadWeights()
        } catch (e: ApiError) {
            saving.error = e
        }
    }
    val weights = stats.weights.orEmpty()
    val today = weights.lastOrNull { it.date == "${LocalDate.now()}" }
    val check = bodyWeightCheck(typed, unit)
    fun text(kg: Double) = "${plain(unit.fromKg(kg))} $unit"
    fun day(w: WeighIn) = LocalDate.parse(w.date).withWeekday

    // Done logs what's typed too, rather than lose it
    fun log(then: () -> Unit) {
        if (typed.isEmpty()) return then()
        tried = true
        if (check.error != null || stats.weights == null) return
        val was = typed
        typed = ""
        tried = false
        saving.run({ typed = typed.ifEmpty { was } }, stats::loadWeights) {
            stats.weighIn(unit.toKg(was.toDouble()))
            buzz.performHapticFeedback(HapticFeedbackType.Confirm)
            then()
        }
    }

    FormSheet(onClose, false, fits = true, foot = { close ->
        MainButton(stringResource(if (saving.busy) R.string.saving else R.string.done), !saving.busy && (typed.isEmpty() || stats.weights != null), { log { close {} } })
    }) {
        val every = member.settings.weighInEvery
        val often = oftenText(every).replaceFirstChar { it.lowercase() }
        SheetTitle(stringResource(R.string.body_weight_title), weights.lastOrNull()?.let { last ->
            val next = LocalDate.parse(last.date).plusDays(every.toLong())
            if (next <= LocalDate.now()) stringResource(R.string.weigh_in_due, often) else stringResource(R.string.next_weigh_in, next.withWeekday, often)
        })
        LogBox(stringResource(R.string.todays_weight, unit.name), typed, today?.let { plain(unit.fromKg(it.kg)) }, check, tried, stats.weights != null && !saving.busy, { typed = it }) { log {} }
        saving.error?.let { WrongText(it.text(), 14) }
        stats.goal?.let { GoalBox(it.kg, weights.lastOrNull()?.kg, unit) }
        if (weights.size > 1) WeightTrend(weights, stats.goal?.kg, unit)
        else if (stats.weights != null) Text(stringResource(R.string.log_two_days), color = colours.quiet, style = archivo(14))
        else if (saving.error == null) Grey(140.dp, radius = 12.dp)
        if (weights.isNotEmpty()) Column(Modifier.padding(top = 4.dp)) {
            Text(stringResource(R.string.weigh_ins), Modifier.padding(bottom = 8.dp).semantics { heading() }, colours.ink, style = archivo(16, 600))
            for (w in weights.asReversed().take(if (all) weights.size else 3)) {
                Removable(text(w.kg), day(w), "", stringResource(R.string.remove_on, text(w.kg), day(w)), !saving.busy) { removing = w }
            }
            if (weights.size > 3) MainButton(stringResource(if (all) R.string.show_fewer else R.string.show_weigh_ins), true, { all = !all }, outline = true)
        }
        removing?.let { gone ->
            Confirm(stringResource(R.string.remove_weight_title, text(gone.kg)), stringResource(R.string.remove_weight_body, day(gone)), stringResource(R.string.remove), {
                saving.run(reload = stats::loadWeights) { stats.remove(gone) }
            }) { removing = null }
        }
    }
}

// The weight they're aiming for: a button until there is one, then how far off it the latest weigh-in is
@Composable
private fun GoalBox(kg: Double?, latest: Double?, unit: WeightUnit) {
    val stats = LocalMember.current.stats
    val saving = rememberSaving()
    var typed by rememberSaveable { mutableStateOf<String?>(null) } // null: not being changed
    fun save(kg: Double?) = saving.run {
        stats.saveGoal(kg)
        typed = null
    }
    fun open() {
        typed = kg?.let { plain(unit.fromKg(it)) }.orEmpty()
        saving.error = null
    }
    val now = typed
    if (now != null) Column(Modifier.group().padding(16.dp), Arrangement.spacedBy(12.dp)) {
        val check = if (now.isEmpty()) Check(R.string.enter_a_weight) else bodyWeightCheck(now, unit)
        FormBox(stringResource(R.string.goal_weight, unit.name), now, BoxKind.Decimal, check) { typed = it }
        saving.error?.let { WrongText(it.text(), 14) }
        SideBySide({ MainButton(stringResource(R.string.cancel), true, { typed = null }, outline = true) }) {
            MainButton(stringResource(if (saving.busy) R.string.saving else R.string.save), !saving.busy && check.error == null, { save(unit.toKg(now.toDouble())) })
        }
        if (kg != null) RedButton(stringResource(R.string.remove_goal), Modifier.offset(x = (-12).dp), !saving.busy) { save(null) }
    } else if (kg != null) Row(Modifier.group().padding(start = 16.dp, top = 10.dp, end = 4.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(stringResource(R.string.goal_weight_is, plain(unit.fromKg(kg)), unit.name), color = colours.ink, style = archivo(16, 600))
            if (latest != null) {
                val left = tenth(unit.fromKg(latest) - unit.fromKg(kg))
                Text(
                    if (left == 0.0) stringResource(R.string.goal_there) else stringResource(if (left > 0) R.string.to_lose else R.string.to_gain, plain(abs(left)), unit.name),
                    color = colours.quiet, style = archivo(13),
                )
            }
        }
        val label = stringResource(R.string.change_goal)
        QuietButton(stringResource(R.string.change), Modifier.semantics { contentDescription = label }, onClick = ::open)
    } else QuietButton(stringResource(R.string.set_goal_weight), Modifier.offset(x = (-12).dp), onClick = ::open)
}

// A body part's measurement for today, and each part's latest with its change since the first
@Composable
fun MeasurementsSheet(onClose: () -> Unit) {
    val member = LocalMember.current
    val stats = member.stats
    val unit = Tape.Unit.of(member.settings.unit)
    val say = rememberSay()
    val buzz = LocalHapticFeedback.current
    val saving = rememberSaving()
    var part by rememberSaveable { mutableStateOf(Tape.Part.Waist) }
    var typed by rememberSaveable { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    LaunchedEffect(stats) {
        try {
            stats.loadTapes()
        } catch (e: ApiError) {
            saving.error = e
        }
    }
    val tapes = stats.tapes.orEmpty()
    val today = tapes.lastOrNull { it.date == "${LocalDate.now()}" && it.part == part }
    val check = unit.check(typed)

    fun log(then: () -> Unit) {
        if (typed.isEmpty()) return then()
        tried = true
        if (check.error != null || stats.tapes == null) return
        val (was, of) = typed to part
        typed = ""
        tried = false
        saving.run({ if (part == of) typed = typed.ifEmpty { was } }, stats::loadTapes) {
            stats.measure(of, unit.toCm(was.toDouble()))
            buzz.performHapticFeedback(HapticFeedbackType.Confirm)
            then()
        }
    }

    FormSheet(onClose, false, fits = true, foot = { close ->
        MainButton(stringResource(if (saving.busy) R.string.saving else R.string.done), !saving.busy && (typed.isEmpty() || stats.tapes != null), { log { close {} } })
    }) {
        SheetTitle(stringResource(R.string.measurements))
        Labelled(R.string.body_part) {
            PickButton(stringResource(R.string.body_part), Tape.Part.entries.map { it to stringResource(it.title) }, part, boxed = true) {
                part = it
                typed = ""
                tried = false
            }
        }
        key(part) {
            LogBox(
                stringResource(R.string.part_today, stringResource(part.title), unit.name), typed, today?.let { plain(unit.fromCm(it.cm)) }, check, tried, stats.tapes != null && !saving.busy,
                { typed = it },
            ) { log {} }
        }
        saving.error?.let { WrongText(it.text(), 14) }
        if (tapes.isNotEmpty()) Column {
            for ((first, last) in Tape.byPart(tapes)) {
                val on = LocalDate.parse(last.date).short
                val name = stringResource(last.part.title)
                val value = "${plain(unit.fromCm(last.cm))} ${unit.name}"
                val sub = if (first == last) on else stringResource(R.string.since, last.change(first, unit, say), LocalDate.parse(first.date).short)
                Removable(name, sub, value, stringResource(R.string.remove_on, "$name, $value", on), !saving.busy) { saving.run(reload = stats::loadTapes) { stats.remove(last) } }
            }
        } else if (stats.tapes != null) Text(stringResource(R.string.measurements_none), color = colours.quiet, style = archivo(14))
        else if (saving.error == null) Grey(60.dp, radius = 12.dp)
    }
}
