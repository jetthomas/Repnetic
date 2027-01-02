package com.jetthomas.repnetic

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.launch

// One at a time, in order, so they're listed as the plan shows them
suspend fun Workouts.addRoutines(routines: List<PlannedRoutine>, unit: WeightUnit, added: (PlannedRoutine) -> Unit) = routines.forEach {
    saveRoutine(newRoutine(it.name, it.rows, unit, it.clientId))
    added(it)
}

private class Swapping(val routine: PlannedRoutine, val row: RoutineRow)

// Ready-made plans: a goal, how many days, a split where two fit those days, and gym or bodyweight only. Then the
// plan's exercises can be swapped, changed or taken out, and its routines added in one tap
@Composable
fun PlansSheet(onClose: () -> Unit) {
    val member = LocalMember.current
    val workouts = member.workouts
    val training = Training.of(LocalContext.current)
    var goal by remember { mutableStateOf("muscle") }
    var days by remember { mutableStateOf("2") }
    var split by remember { mutableStateOf("") }
    var equipment by remember { mutableStateOf("gym") }
    var swapping by remember { mutableStateOf<Swapping?>(null) }
    var adding by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val splits = training.days.first { it.id == days }.splits
    val splitNow = (splits.find { it.id == split } ?: splits.first()).id // another number of days keeps the split if it fits them too
    val isReady = workouts.library.isNotEmpty()
    // Another choice starts that plan afresh
    var plan by remember(goal, splitNow, equipment, isReady) { mutableStateOf(training.plan(goal, splitNow, equipment, workouts.library)) }
    val routines = plan.filter { it.rows.isNotEmpty() }
    val left = workouts.routinesLeft(member.plus)
    LaunchedEffect(workouts) {
        try {
            workouts.loadLibrary()
        } catch (e: ApiError) {
            error = e
        }
    }

    fun change(routine: PlannedRoutine, edit: (List<RoutineRow>) -> List<RoutineRow>) {
        plan = plan.map { if (it.clientId == routine.clientId) it.copy(rows = edit(it.rows)) else it }
    }

    FormSheet(onClose, adding, foot = { close ->
        error?.let { WrongText(it.text(), 14) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.widthIn(max = 120.dp)) { MainButton(stringResource(R.string.cancel), !adding, { close {} }, outline = true) }
            val text = if (adding) stringResource(R.string.adding) else pluralStringResource(R.plurals.add_routines, routines.size, routines.size)
            Box(Modifier.weight(1f)) {
                MainButton(text, !adding && routines.isNotEmpty() && routines.size <= left && routines.all { r -> r.rows.all { it.isValid(WeightUnit.kg) } }, {
                    adding = true
                    error = null
                    workouts.launch({ error = it }) {
                        try {
                            // Each goes from the list once it's in, so trying again adds only the rest
                            workouts.addRoutines(routines, member.settings.unit) { done -> plan = plan.filter { it.clientId != done.clientId } }
                            close {}
                        } finally {
                            adding = false
                        }
                    }
                })
            }
        }
    }) {
        SheetTitle(stringResource(R.string.plans), stringResource(R.string.plans_about))
        Labelled(R.string.goal) { Segmented(training.goals.map { it.id to named(it.name) }, goal) { goal = it } }
        Labelled(R.string.days_a_week) { Segmented(training.days.map { it.id to named(it.name) }, days) { days = it } }
        if (splits.size > 1) Labelled(R.string.split) { Segmented(splits.map { it.id to named(it.name) }, splitNow) { split = it } }
        Labelled(R.string.equipment) { Segmented(training.equipment.map { it.id to named(it.name) }, equipment) { equipment = it } }
        if (!isReady && error == null) Busy()
        routines.forEach { routine -> key(routine.clientId) { PlannedRows(routine, { swapping = Swapping(routine, it) }) { change(routine, it) } } }
        if (routines.size > left) Text(
            stringResource(R.string.too_many_routines, routines.size, Routine.FREE, routines.size - left), color = colours.quiet, style = archivo(14),
        )
        swapping?.let { now ->
            MenuSheet(stringResource(R.string.swap_exercise), now.row.options.map { other ->
                MenuAction(other.name, picked = other.id == now.row.exerciseId) {
                    change(now.routine) { rows -> rows.map { if (it.key == now.row.key) it.copy(exerciseId = other.id, name = other.name) else it } }
                }
            }, { swapping = null })
        }
    }
}

@Composable
private fun PlannedRows(routine: PlannedRoutine, swap: (RoutineRow) -> Unit, change: ((List<RoutineRow>) -> List<RoutineRow>) -> Unit) = Column {
    fun edit(row: RoutineRow, how: (RoutineRow) -> RoutineRow) = change { rows -> rows.map { if (it.key == row.key) how(it) else it } }
    Row(Modifier.padding(top = 8.dp, end = 46.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(routine.name, Modifier.weight(1f).semantics { heading() }, colours.ink, style = archivo(16, 700))
        Text(stringResource(R.string.sets_by_reps), Modifier.clearAndSetSemantics {}, colours.quiet, style = archivo(13))
    }
    routine.rows.forEach { row ->
        key(row.key) {
            Row(Modifier.heightIn(min = 56.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                val label = stringResource(R.string.or_substitute, row.name)
                Row(
                    Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button) { swap(row) }.semantics { contentDescription = label }.heightIn(min = 48.dp),
                    Arrangement.spacedBy(4.dp), Alignment.CenterVertically,
                ) {
                    Text(row.name, Modifier.weight(1f, fill = false), colours.ink, style = archivo(15))
                    Icon(painterResource(R.drawable.down), null, Modifier.size(18.dp), colours.quiet)
                }
                NumberBox(stringResource(R.string.named_sets, row.name), row.sets, Modifier.width(46.dp), most = 2, wrong = row.setsCheck.error != null) { text -> edit(row) { it.copy(sets = text) } }
                Text("×", Modifier.clearAndSetSemantics {}, colours.quiet, style = archivo(15))
                NumberBox(stringResource(R.string.named_reps, row.name), row.reps, Modifier.width(46.dp), wrong = row.repsCheck.error != null) { text -> edit(row) { it.copy(reps = text) } }
                TakeOut(row.name, Modifier.offset(x = 8.dp)) { change { rows -> rows.filter { it.key != row.key } } }
            }
            (row.setsCheck.error ?: row.repsCheck.error)?.let { WrongText(stringResource(it)) }
        }
    }
}

@Composable
private fun TakeOut(name: String, modifier: Modifier, onClick: () -> Unit) {
    val label = stringResource(R.string.remove_label, name)
    IconButton(onClick, modifier.size(40.dp, 48.dp).semantics { contentDescription = label }) { Icon(painterResource(R.drawable.close), null, Modifier.size(18.dp), colours.quiet) }
}

private val suggestedFor = mapOf(
    "push" to R.string.suggested_push, "pull" to R.string.suggested_pull, "leg" to R.string.suggested_leg,
    "upper" to R.string.suggested_upper, "lower" to R.string.suggested_lower, "full body" to R.string.suggested_full,
)

// Whose routine it is, when a PT makes it for a client
class ForClient(val first: String, val save: suspend (NewRoutine, Int?) -> Unit, val delete: suspend (Int) -> Unit)

// Makes a routine, or changes one: a name, then exercises in order, each with its sets and what to aim for
@Composable
fun RoutineEditor(routine: Routine?, onClose: () -> Unit, client: ForClient? = null) {
    val member = LocalMember.current
    val workouts = member.workouts
    val unit = member.settings.unit
    val opened = remember { routine?.let { RoutineRow.rows(it, unit) }.orEmpty() }
    var name by remember { mutableStateOf(routine?.name.orEmpty()) }
    var rows by remember { mutableStateOf(opened) }
    val reorder = rememberReorder()
    val clientId = remember { newId() } // the same if it's sent again
    var picking by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var tried by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var isEmpty by remember { mutableStateOf(false) } // sent without an exercise
    var error by remember { mutableStateOf<ApiError?>(null) }
    val nameCheck = Check(if (name.isBlank()) R.string.routine_name_missing else null)
    val isChanged = name != routine?.name.orEmpty() || rows.map { it.exerciseId } != opened.map { it.exerciseId }
    LaunchedEffect(workouts) { // for the suggestions, which it works without
        try {
            workouts.loadLibrary()
        } catch (_: ApiError) {
        }
    }

    fun add(exercise: LibraryExercise) {
        isEmpty = false
        rows = rows + RoutineRow(exercise.id, exercise.name)
    }

    fun run(close: (() -> Unit) -> Unit, work: suspend () -> Unit) {
        saving = true
        error = null
        workouts.launch({ error = it }) {
            try {
                work()
                close {}
            } finally {
                saving = false
            }
        }
    }

    FormSheet(onClose, saving || isChanged, foot = { close ->
        if (isEmpty) WrongText(stringResource(R.string.routine_exercise_missing), 14)
        error?.let { WrongText(it.text(), 14) }
        SideBySide({ MainButton(stringResource(R.string.cancel), !saving, { close {} }, outline = true) }) {
            MainButton(stringResource(if (saving) R.string.saving else if (routine == null) R.string.save_routine else R.string.save_changes), !saving, {
                tried = true
                if (nameCheck.error == null && rows.all { it.isValid(unit) }) {
                    isEmpty = rows.isEmpty()
                    if (!isEmpty) run(close) { (client?.save ?: workouts::saveRoutine)(newRoutine(name, rows, unit, if (routine == null) clientId else null), routine?.id) }
                }
            })
        }
    }) { close ->
        SheetTitle(if (routine != null) stringResource(R.string.edit_routine) else client?.let { stringResource(R.string.new_routine_for, it.first) } ?: stringResource(R.string.new_routine))
        FormBox(stringResource(R.string.name), name, BoxKind.Words(200), nameCheck, hint = stringResource(R.string.push_day), tried = tried) { name = it }
        if (rows.isNotEmpty()) ReorderList(reorder, rows.map { it.key }) {
            val isDragging = reorder.held != null
            rows.forEachIndexed { i, row ->
                key(row.key) {
                    fun change(edit: (RoutineRow) -> RoutineRow) {
                        rows = rows.map { if (it.key == row.key) edit(it) else it }
                    }
                    Box(Modifier.reorderable(i, reorder)) {
                        if (isDragging) ClosedRow(row.name, rows.groups.any { i in it && it.count() > 1 }, Modifier.padding(start = 16.dp, end = 52.dp)) else Column {
                            RowBoxes(row, unit, member.settings.showsRir, rows.size > 1, ::change) { rows = rows.takeOut(rows.indexOfFirst { it.key == row.key }) }
                            if (i + 1 < rows.size) SupersetLink(row.withNext) { change { it.copy(withNext = !it.withNext) } }
                        }
                        if (rows.size > 1) DragHandle(
                            row, row.name, rows, reorder, Modifier.align(Alignment.TopEnd).padding(end = if (isDragging) 4.dp else 28.dp), {},
                        ) { move -> rows = move(rows) }
                    }
                }
            }
        }
        MainButton(stringResource(R.string.add_exercise), true, { picking = true }, outline = true)
        val (day, found) = remember(rows, workouts.library, name) { Suggestions.find(rows.map { it.exerciseId }, workouts.library, name) }
        if (day != null && found.isNotEmpty()) Column {
            Text(stringResource(suggestedFor.getValue(day)), Modifier.padding(bottom = 8.dp).semantics { heading() }, colours.quiet, style = archivo(14, 500))
            found.forEach { (exercise, why) ->
                HorizontalDivider(color = colours.cardEdge)
                Row(Modifier.padding(vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                        Text(exercise.name, color = colours.ink, style = archivo(16))
                        Text(why, color = colours.quiet, style = archivo(13))
                    }
                    val label = stringResource(R.string.add_named_for, exercise.name, why)
                    PillButton(stringResource(R.string.plus_add), { add(exercise) }, Modifier.semantics { contentDescription = label })
                }
            }
        }
        if (routine != null) QuietButton(stringResource(R.string.delete_routine), Modifier.align(Alignment.CenterHorizontally), !saving) { deleting = true }

        if (picking) ExercisePicker(stringResource(R.string.add_exercise), stringResource(R.string.add_to_routine), { picking = false }, sharedOnly = client != null, onPick = ::add)
        if (deleting && routine != null) Confirm(
            stringResource(R.string.delete_named, routine.name), client?.let { stringResource(R.string.delete_client_routine, it.first) } ?: stringResource(R.string.delete_routine_body),
            stringResource(R.string.delete), { run(close) { (client?.delete ?: workouts::deleteRoutine)(routine.id) } },
        ) { deleting = false }
    }
}

@Composable
private fun RowBoxes(row: RoutineRow, unit: WeightUnit, rir: Boolean, hasHandle: Boolean, change: ((RoutineRow) -> RoutineRow) -> Unit, remove: () -> Unit) =
    Column(Modifier.padding(bottom = 8.dp), Arrangement.spacedBy(4.dp)) {
        val any = stringResource(R.string.any)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(row.name, Modifier.weight(1f).padding(end = if (hasHandle) 48.dp else 0.dp), colours.ink, style = archivo(16, 600))
            TakeOut(row.name, Modifier.offset(x = 12.dp), remove)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            @Composable
            fun box(label: String, box: @Composable () -> Unit) = Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                Text(label, Modifier.clearAndSetSemantics {}, colours.quiet, style = archivo(12, 500))
                box()
            }
            box(stringResource(R.string.sets_label)) {
                NumberBox(stringResource(R.string.named_sets, row.name), row.sets, most = 2, wrong = row.setsCheck.error != null) { text -> change { it.copy(sets = text) } }
            }
            box(stringResource(R.string.reps)) {
                NumberBox(stringResource(R.string.named_reps, row.name), row.reps, hint = any, wrong = row.repsCheck.error != null) { text -> change { it.copy(reps = text) } }
            }
            box(unit.name) {
                NumberBox(stringResource(R.string.named_weight, row.name, unit.name), row.weight, hint = any, decimal = true, wrong = row.weightCheck(unit).error != null) { text ->
                    change { it.copy(weight = text, kg = null) }
                }
            }
            if (rir) box(stringResource(R.string.rir)) {
                NumberBox(stringResource(R.string.named_rir, row.name), row.rir, hint = any, most = 2, wrong = row.rirCheck.error != null) { text -> change { it.copy(rir = text) } }
            }
        }
        listOf(row.setsCheck, row.repsCheck, row.weightCheck(unit), row.rirCheck).find { it.error != null }?.let { WrongText(stringResource(it.error!!, *it.args.toTypedArray())) }
    }

// Between two exercises: whether they're done as a superset
@Composable
private fun SupersetLink(on: Boolean, toggle: () -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
    HorizontalDivider(Modifier.weight(1f), color = colours.cardEdge)
    Box(Modifier.clip(CircleShape).toggleable(on, role = Role.Button) { toggle() }.heightIn(min = 48.dp), Alignment.Center) {
        Text(
            stringResource(if (on) R.string.superset_short else R.string.make_superset),
            Modifier.background(if (on) colours.ink else Color.Transparent, CircleShape).padding(horizontal = 14.dp, vertical = 7.dp), if (on) colours.onInk else colours.quiet, style = archivo(13, 600),
        )
    }
    HorizontalDivider(Modifier.weight(1f), color = colours.cardEdge)
}
