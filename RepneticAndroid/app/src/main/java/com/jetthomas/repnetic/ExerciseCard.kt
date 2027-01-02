package com.jetthomas.repnetic

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.text.DecimalFormatSymbols
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// "80 × 8" from last time; "+10 × 8" when the 10 was added to the member's body weight
private fun lastTime(last: LastSet?, exercise: WorkExercise, unit: WeightUnit): String? {
    val kg = last?.weightKg ?: return null
    return "${if (exercise.isBodyweight && kg > 0) "+" else ""}${plain(unit.fromKg(kg))} × ${last.reps ?: return null}"
}

// An exercise that isn't open: a mark per set, red once it's ticked. A tap opens it.
// hasHandle: room for it at the end
@Composable
fun ExerciseRow(exercise: WorkExercise, unit: WeightUnit, hasHandle: Boolean, open: () -> Unit) = Row(
    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = open).heightIn(min = 68.dp)
        .padding(start = 16.dp, top = 8.dp, end = if (hasHandle) 52.dp else 16.dp, bottom = 8.dp),
    Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
        Text(exercise.name, color = colours.ink, style = archivo(17, 600, 75f))
        val sets = pluralStringResource(R.plurals.sets, exercise.sets.size, exercise.sets.size)
        val last = lastTime(exercise.previous.find { it.type != SetType.Warmup && it.reps != null }, exercise, unit)
        Text(
            if (exercise.sets.all { it.done }) stringResource(R.string.done)
            else if (last != null) stringResource(R.string.sets_last, sets, last) else sets,
            color = colours.quiet, style = archivo(13),
        )
    }
    Row(Modifier.widthIn(max = 120.dp), Arrangement.spacedBy(4.dp, Alignment.End)) {
        exercise.sets.forEach { set ->
            Box(Modifier.weight(1f, fill = false).widthIn(max = 18.dp).fillMaxWidth().height(6.dp).background(if (set.done) plateRed else colours.ink.copy(alpha = 0.18f), CircleShape))
        }
    }
}

// The exercise open: the bar loaded for its next set, and one row per set. swap: null picks from the whole library
@Composable
fun ExerciseCard(
    exercise: WorkExercise, draft: Draft, place: Int, hasHandle: Boolean, change: ((WorkExercise) -> WorkExercise) -> Unit, tick: (Int) -> Unit,
    remove: () -> Unit, askToRemove: () -> Unit, swap: (LibraryExercise?) -> Unit,
) {
    val settings = LocalMember.current.settings
    val training = Training.of(LocalContext.current)
    val unit = draft.unit
    val next = exercise.sets.indexOfFirst { !it.done }
    var removed by remember { mutableStateOf<Removed?>(null) }
    var noting by remember { mutableStateOf(false) }
    var plates by remember { mutableStateOf(false) }
    val hasNote = noting || exercise.notes.isNotEmpty()
    // The set the bar is loaded for: the next, or the last once all are ticked
    val onBar = exercise.filled(if (next < 0) exercise.sets.lastIndex else next, unit).weight
    val side = settings.plates(onBar.toDoubleOrNull() ?: 0.0, unit, exercise.plates)

    Column(Modifier.panel(), Arrangement.spacedBy(12.dp)) {
        Column {
            Row(Modifier.padding(start = 16.dp, top = 8.dp, end = if (hasHandle) 48.dp else 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Heading(exercise.name, 22, Modifier.weight(1f))
                Box(Modifier.align(Alignment.Top)) {
                    Menu(exercise, draft, place, hasNote, { on ->
                        noting = on
                        if (!on) change { it.copy(notes = "") }
                    }, {
                        removed = null // new rows before its place would put it back in the wrong one
                        change(it)
                    }, { plates = true }, swap, remove)
                }
            }
            // Kept while it's on (laid out like last time), so it can still be turned off. Not to change once a set is ticked
            if (exercise.unilateral || training.isOneSided(exercise.name)) TickRow(
                stringResource(R.string.unilateral), exercise.unilateral, Modifier.padding(horizontal = 8.dp), !exercise.isStarted,
            ) { on ->
                removed = null // the set it would put back is in the old layout
                change { it.withSides(on) }
            }
        }
        // A tap anywhere on it changes the plates
        if (exercise.equipment == "barbell") Column(Modifier.clickable(role = Role.Button) { plates = true }, Arrangement.spacedBy(4.dp)) {
            Barbell(side, unit)
            Row(Modifier.padding(horizontal = 16.dp), Arrangement.spacedBy(12.dp)) {
                Text(
                    if (side.isNotEmpty()) stringResource(R.string.each_side, side.joinToString(" + ", transform = ::plain))
                    else stringResource(if ((onBar.toDoubleOrNull() ?: 0.0) > 0) R.string.just_bar else R.string.type_weight),
                    Modifier.weight(1f), colours.quiet, style = archivo(13),
                )
                Text(stringResource(R.string.change_plates), color = colours.ink, style = archivo(13, 600))
            }
        }
        Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp), Arrangement.spacedBy(12.dp)) {
            if (exercise.isBodyweight) {
                if (draft.bodyKg == null) BodyWeightAsk(unit)
                else Text(stringResource(R.string.body_weight, plain(unit.fromKg(draft.bodyKg)), unit.name), color = colours.quiet, style = archivo(14))
            }
            exercise.suggestion(unit)?.let {
                val weight = "${plain(unit.fromKg(it.topKg))} $unit"
                Text(stringResource(if (it.up) R.string.try_up else R.string.stay_at, weight), color = colours.ink, style = archivo(15))
            }
            Sets(exercise, unit, if (draft.past) -1 else next, settings.showsRir, removed, { removed = it }, change, tick, askToRemove)
            exercise.sets.lastOrNull { it.done && it.pr }?.let { best ->
                val plus = if (exercise.isBodyweight) "+" else ""
                Text(
                    if (best.exactKg(unit) == 0.0) stringResource(R.string.new_best_reps, best.reps)
                    else stringResource(R.string.new_best, "$plus${best.weight} $unit", best.reps),
                    Modifier.background(plateRed.copy(alpha = 0.16f), CircleShape).padding(horizontal = 12.dp, vertical = 6.dp),
                    colours.redText, style = archivo(13, 600),
                )
            }
            if (hasNote) TextBox(
                exercise.notes, stringResource(R.string.notes_on, exercise.name), { it.take(500) }, { text -> change { it.copy(notes = text) } },
                Modifier.fillMaxWidth(), stringResource(R.string.add_note), archivo(15), KeyboardOptions(KeyboardCapitalization.Sentences),
            )
            DashedButton(stringResource(R.string.add_set)) { change { it.addSet() } }
        }
    }
    // Every set ticked: only a look, as a ticked set's weight is locked
    if (plates) PlateSheet(onBar, side, unit, { plates = false }, if (next < 0) null else { weight, on ->
        change { e -> e.withSet(next) { it.copy(weight = plain(weight), kg = null) }.copy(plates = on) }
    })
}

@Composable
private fun TickRow(text: String, on: Boolean, modifier: Modifier, enabled: Boolean, onChange: (Boolean) -> Unit) = Row(
    modifier.alpha(if (enabled) 1f else 0.5f).clip(RoundedCornerShape(8.dp)).toggleable(on, enabled, Role.Checkbox, onValueChange = onChange).heightIn(min = 48.dp).padding(horizontal = 8.dp),
    Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
) {
    val box = RoundedCornerShape(5.dp)
    Box(Modifier.size(20.dp).background(if (on) colours.ink else Color.Transparent, box).border(1.5.dp, if (on) colours.ink else colours.quiet, box), Alignment.Center) {
        if (on) Icon(painterResource(R.drawable.tick), null, Modifier.size(14.dp), colours.onInk)
    }
    Text(text, color = colours.ink, style = archivo(15))
}

private enum class MenuPart { More, Rest, HowTo, Swap }

@Composable
private fun Menu(
    exercise: WorkExercise, draft: Draft, place: Int, hasNote: Boolean, onNote: (Boolean) -> Unit, change: ((WorkExercise) -> WorkExercise) -> Unit,
    plates: () -> Unit, swap: (LibraryExercise?) -> Unit, remove: () -> Unit,
) {
    val member = LocalMember.current
    val (workouts, settings) = member.workouts to member.settings
    val context = LocalContext.current
    var open by remember { mutableStateOf<MenuPart?>(null) }
    val label = stringResource(R.string.more_for, exercise.name)
    val own = settings.ownRest(exercise.exerciseId)
    val inLibrary = workouts.library.find { it.id == exercise.exerciseId }
    val close = { open = null }
    IconButton({ open = MenuPart.More }, Modifier.semantics { contentDescription = label }) { Icon(painterResource(R.drawable.more), null, tint = colours.quiet) }
    when (open) {
        null -> {}
        MenuPart.More -> MenuSheet(exercise.name, buildList {
            @Composable
            fun line(text: Int, danger: Boolean = false, hint: String? = null, action: () -> Unit) = add(MenuAction(stringResource(text), hint, danger, run = action))
            val warmups = exercise.warmups(draft.unit, settings.bar(draft.unit))
            val last = place + 1 == draft.exercises.size
            if (inLibrary?.howTo == true) line(R.string.how_to, hint = if (member.plus) null else stringResource(R.string.plus)) { open = MenuPart.HowTo }
            // One typed in afterwards has no rests to time
            if (!draft.past) line(R.string.rest_between_sets, hint = clock((if (own > 0) own else settings.rest).toLong())) { open = MenuPart.Rest }
            if (exercise.equipment == "barbell") line(R.string.plates, action = plates)
            if (warmups.isNotEmpty()) line(R.string.add_warmups) { change { it.addWarmups(warmups) } }
            line(if (hasNote) R.string.remove_note else R.string.add_note) { onNote(!hasNote) }
            if (!last) line(if (exercise.withNext) R.string.superset_split else R.string.superset) { change { it.copy(withNext = !it.withNext) } }
            fun move(by: Int) = workouts.change { it.copy(exercises = it.exercises.moved(place, by)) }
            if (place > 0) line(R.string.move_up) { move(-1) }
            if (!last) line(R.string.move_down) { move(1) }
            if (!exercise.isStarted) line(R.string.swap_exercise) {
                if (Training.of(context).standIns(exercise, workouts.library).isEmpty()) swap(null) else open = MenuPart.Swap
            }
            line(R.string.remove_exercise, danger = true, action = remove)
        }, close)
        MenuPart.Rest -> MenuSheet(stringResource(R.string.rest_between_sets), (listOf(0) + Settings.restChoices).map { seconds ->
            MenuAction(if (seconds == 0) stringResource(R.string.usual_rest, clock(settings.rest.toLong())) else clock(seconds.toLong()), picked = seconds == own) {
                settings.setOwnRest(exercise.exerciseId, seconds)
            }
        }, close) { Text(exercise.name, color = colours.quiet, style = archivo(15)) }
        MenuPart.HowTo -> inLibrary?.let { HowToSheet(it, close) }
        MenuPart.Swap -> MenuSheet(
            stringResource(R.string.swap_named, exercise.name),
            Training.of(context).standIns(exercise, workouts.library).map { other -> MenuAction(other.name) { swap(other) } } +
                MenuAction(stringResource(R.string.pick_another)) { swap(null) },
            close,
        ) { Text(stringResource(R.string.this_workout_only), color = colours.quiet, style = archivo(14)) }
    }
}

// No weigh-in yet: asks for the member's body weight, which is saved as today's
@Composable
private fun BodyWeightAsk(unit: WeightUnit) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val workouts = LocalMember.current.workouts
    var weight by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val check = bodyWeightCheck(weight, unit)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FormBox(stringResource(R.string.your_body_weight, unit.name), weight, BoxKind.Decimal, check, Modifier.weight(1f)) { weight = it }
        PillButton(stringResource(if (saving) R.string.saving else R.string.save), {
            saving = true
            error = null
            workouts.launch({ error = it }) {
                try {
                    workouts.saveBodyWeight(unit.toKg(weight.toDouble()))
                } finally {
                    saving = false
                }
            }
        }, Modifier.padding(top = 28.dp), enabled = !saving && weight.toDoubleOrNull() != null && check.error == null)
    }
    error?.let { WrongText(it.text(), 14) }
}

private class Removed(val at: Int, val label: String, val set: WorkSet, val last: LastSet?)

@Composable
private fun Sets(
    exercise: WorkExercise, unit: WeightUnit, next: Int, rir: Boolean, removed: Removed?, onRemoved: (Removed?) -> Unit,
    change: ((WorkExercise) -> WorkExercise) -> Unit, tick: (Int) -> Unit, askToRemove: () -> Unit,
) = CapText(if (rir) 1.2f else 1.35f) { // larger text would leave no room for the numbers
    LaunchedEffect(removed) {
        if (removed != null) {
            delay(5000)
            onRemoved(null)
        }
    }
    // In its place for 5 seconds, with Undo where the × was
    @Composable
    fun undo(at: Int) {
        val gone = removed?.takeIf { it.at == at } ?: return
        Row(Modifier.padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.set_removed, gone.label), Modifier.weight(1f), colours.quiet, style = archivo(14))
            PillButton(stringResource(R.string.undo), {
                change { it.putBack(gone.set, gone.last, gone.at) }
                onRemoved(null)
            })
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.clearAndSetSemantics {}, Arrangement.spacedBy(4.dp)) {
            @Composable
            fun head(text: String, modifier: Modifier) =
                Text(text, modifier, colours.quiet, textAlign = TextAlign.Center, overflow = TextOverflow.Visible, softWrap = false, style = archivo(12, 500))
            head(stringResource(R.string.set), Modifier.width(32.dp))
            head(stringResource(R.string.previous), Modifier.width(if (rir) 52.dp else 60.dp))
            head((if (exercise.isBodyweight) "+" else "") + unit, Modifier.weight(1f))
            head(stringResource(R.string.reps), Modifier.weight(1f))
            if (rir) head(stringResource(R.string.rir), Modifier.width(36.dp))
            Box(Modifier.width(if (rir) 80.dp else 92.dp))
        }
        exercise.sets.forEachIndexed { j, set ->
            undo(j)
            key(set.id) {
                SetRow(exercise, j, unit, rir, j == next, { edit -> change { it.withSet(j, edit) } }, { tick(j) }) {
                    if (exercise.sets.size == 1) askToRemove() else {
                        onRemoved(Removed(j, exercise.label(j), set, exercise.previous(j)))
                        change { it.removeSet(j) }
                    }
                }
            }
        }
        undo(exercise.sets.size)
    }
}

@Composable
private fun SetRow(
    exercise: WorkExercise, j: Int, unit: WeightUnit, rir: Boolean, isNext: Boolean, change: ((WorkSet) -> WorkSet) -> Unit, tick: () -> Unit, remove: () -> Unit,
) {
    val set = exercise.sets[j]
    val ready = exercise.filled(j, unit, rir)
    val label = exercise.label(j)
    val canTick = set.done || ready.isValid(unit) // nothing to log until there's a weight and at least 1 rep
    val back = if (set.done) plateRed.copy(alpha = if (set.pr) 0.32f else 0.2f) else if (isNext) colours.ink.copy(alpha = 0.07f) else Color.Transparent
    Row(
        Modifier.fillMaxWidth().background(back, RoundedCornerShape(12.dp)).padding(vertical = 4.dp),
        Arrangement.spacedBy(4.dp), Alignment.CenterVertically,
    ) {
        TypeButton(set.type, label) { type -> change { it.copy(type = type) } }
        val last = lastTime(exercise.previous(j), exercise, unit)
        val spoken = if (last == null) stringResource(R.string.no_last_time) else stringResource(R.string.last_time, last)
        Text(
            last ?: "–", Modifier.width(if (rir) 52.dp else 60.dp).clearAndSetSemantics { contentDescription = spoken }, colours.quiet, textAlign = TextAlign.Center,
            maxLines = 1, softWrap = false, style = archivo(if ((last?.length ?: 0) > if (rir) 7 else 8) 12 else 14, width = 75f),
        )
        val mark = remember { DecimalFormatSymbols.getInstance(Words.locale).decimalSeparator.toString() }
        Number(set.weight.replace(".", mark), ready.weight.replace(".", mark), stringResource(R.string.set_weight, label, unit.name), KeyboardType.Decimal, set.done, ::cleanWeight, {
            // Leaving the box drops a decimal point with nothing after it
            if (!it && set.weight.endsWith('.')) change { now -> now.copy(weight = now.weight.trimEnd('.')) }
        }) { text -> change { it.copy(weight = text) } }
        Number(set.reps, ready.reps, stringResource(R.string.set_reps, label), KeyboardType.Number, set.done, ::cleanReps) { text -> change { it.copy(reps = text) } }
        if (rir) Row(Modifier.width(36.dp)) {
            Number(set.rir, if (set.type == SetType.Warmup) "" else ready.rir, stringResource(R.string.set_rir, label), KeyboardType.Number, set.done, { text ->
                text.takeIf { it.isEmpty() || it == "10" || it.length == 1 && it[0] in '0'..'9' }
            }) { text -> change { it.copy(rir = text) } }
        }
        val doneLabel = stringResource(R.string.set_done, label)
        val box = RoundedCornerShape(10.dp)
        Box(
            Modifier.size(44.dp).bounces(set.done).alpha(if (canTick) 1f else 0.4f).clip(box).background(if (set.done) plateRed else Color.Transparent)
                .border(1.dp, if (set.done) plateRed else colours.fieldEdge, box)
                .toggleable(set.done, canTick, Role.Checkbox) { tick() }.semantics { contentDescription = doneLabel },
            Alignment.Center,
        ) { Icon(painterResource(R.drawable.tick), null, Modifier.size(20.dp), if (set.done) Color.White else colours.quiet) }
        val removeLabel = stringResource(R.string.remove_set, label)
        IconButton(remove, Modifier.size(if (rir) 32.dp else 44.dp, 44.dp).semantics { contentDescription = removeLabel }) {
            Icon(painterResource(R.drawable.close), null, Modifier.size(20.dp), colours.quiet)
        }
    }
    val most = unit.fromKg(1000.0)
    val wrong = when {
        (set.weight.toDoubleOrNull() ?: 0.0) > most -> stringResource(R.string.weight_wrong, plain(most), unit.name)
        set.reps.isNotEmpty() && (set.reps.toIntOrNull() ?: 0) !in 1..1000 -> stringResource(R.string.reps_wrong)
        else -> null
    }
    if (wrong != null) {
        // The keyboard would be over it
        val shown = remember { BringIntoViewRequester() }
        LaunchedEffect(wrong) { shown.bringIntoView() }
        Text(
            wrong, Modifier.bringIntoViewRequester(shown).padding(horizontal = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
            colours.wrong, style = archivo(13),
        )
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.Number(
    value: String, hint: String, label: String, keyboard: KeyboardType, done: Boolean, clean: (String) -> String?, onFocus: (Boolean) -> Unit = {},
    onChange: (String) -> Unit,
) {
    val style = archivo(16, 700, 75f).copy(textAlign = TextAlign.Center)
    if (done) {
        Text(value, Modifier.weight(1f).semantics { contentDescription = "$label $value" }, colours.ink, style = style)
    } else {
        // A comma the phone's keyboard typed is kept as a point, and shown as the phone writes it
        TextBox(value, label, clean, onChange, Modifier.weight(1f), hint, style, KeyboardOptions(keyboardType = keyboard, imeAction = ImeAction.Done), onFocus = onFocus)
    }
}

@Composable
private fun TypeButton(type: SetType?, label: String, onPick: (SetType?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val spoken = stringResource(R.string.set_type, label)
    Box(
        Modifier.size(32.dp, 44.dp).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button) { open = true }
            .clearAndSetSemantics { contentDescription = spoken },
        Alignment.Center,
    ) { Text(label, color = if (type == SetType.Warmup) colours.quiet else colours.ink, style = archivo(16, 700, 75f)) }
    val types = listOf(null to R.string.normal_set) + SetType.entries.map { it to it.title }
    if (open) MenuSheet(stringResource(R.string.type_of_set, label), types.map { (choice, text) ->
        MenuAction(stringResource(text), choice?.letter, picked = choice == type) { onPick(choice) }
    }, { open = false })
}

private class Plate(val width: Dp, val height: Dp, val colour: Long, val dark: Boolean)

private val plateLooks = mapOf(
    WeightUnit.kg to mapOf(
        25.0 to Plate(34.dp, 132.dp, 0xFFD9302B, false), 20.0 to Plate(31.dp, 132.dp, 0xFF2F6FDB, false),
        15.0 to Plate(27.dp, 116.dp, 0xFFF0C419, true), 10.0 to Plate(23.dp, 98.dp, 0xFF23824A, false),
        5.0 to Plate(20.dp, 74.dp, 0xFFF4F4F2, true), 2.5 to Plate(12.dp, 56.dp, 0xFFA3A29D, true), 1.25 to Plate(10.dp, 44.dp, 0xFFA3A29D, true),
    ),
    WeightUnit.lb to mapOf(
        45.0 to Plate(34.dp, 132.dp, 0xFF2F6FDB, false), 35.0 to Plate(30.dp, 116.dp, 0xFFF0C419, true),
        25.0 to Plate(27.dp, 98.dp, 0xFF23824A, false), 10.0 to Plate(22.dp, 74.dp, 0xFFF4F4F2, true),
        5.0 to Plate(12.dp, 56.dp, 0xFFA3A29D, true), 2.5 to Plate(10.dp, 44.dp, 0xFFA3A29D, true),
    ),
)

// One end of a loaded bar, its plates in the colours of a competition set. Hidden from TalkBack: the line under it
// says the same. take: takes plate i off
@Composable
fun Barbell(side: List<Double>, unit: WeightUnit, modifier: Modifier = Modifier, take: ((Int) -> Unit)? = null) = BoxWithConstraints(modifier.fillMaxWidth()) {
    // A very heavy bar's plates get thinner, to fit
    val thin = min(1f, (maxWidth - 93.dp) / side.fold(1.dp) { all, size -> all + plateLooks.getValue(unit).getValue(size).width + 2.dp })
    fun metal(top: Long, bottom: Long) = Brush.verticalGradient(listOf(Color(top), Color(bottom)))
    Row(Modifier.fillMaxWidth().height(140.dp).then(if (take == null) Modifier.clearAndSetSemantics {} else Modifier), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).height(9.dp).background(metal(0xFFD9DADC, 0xFF77797F)))
        Box(Modifier.size(11.dp, 32.dp).background(metal(0xFFE8E9EB, 0xFF84868C), RoundedCornerShape(2.dp)))
        side.forEachIndexed { i, size ->
            val look = plateLooks.getValue(unit).getValue(size)
            val shape = RoundedCornerShape(6.dp)
            val label = stringResource(R.string.take_off, "${plain(size)} $unit")
            Box(
                Modifier.padding(horizontal = 1.dp).size(look.width * thin, look.height).clip(shape).background(Color(look.colour)).border(1.dp, Color.Black.copy(alpha = 0.15f), shape)
                    .then(if (take == null) Modifier else Modifier.clickable(role = Role.Button) { take(i) }.clearAndSetSemantics { contentDescription = label }),
                Alignment.Center,
            ) {
                if (look.width * thin >= 20.dp) CapText(1f) {
                    Text(plain(size), color = if (look.dark) Color(0xFF18191B) else Color.White, maxLines = 1, softWrap = false, style = archivo(13, 800))
                }
            }
        }
        Box(Modifier.size(58.dp, 18.dp).background(metal(0xFFE0E1E3, 0xFF84868C), RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp)))
    }
}
