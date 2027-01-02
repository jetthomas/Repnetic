package com.jetthomas.repnetic

import android.text.format.DateFormat
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalView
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
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun WorkoutScreen() {
    val draft = LocalMember.current.workouts.current
    if (draft == null) StartScreen() else key(draft.clientId) { ActiveWorkout(draft) }
}

private sealed interface Start {
    data object Plans : Start
    data class Edit(val routine: Routine?) : Start // null: a new one
    data class Past(val id: Int) : Start
}

// No workout in progress: an empty one, one done earlier, a routine, and the last few done
@Composable
private fun StartScreen() {
    val workouts = LocalMember.current.workouts
    var starting by remember { mutableStateOf<Int?>(null) }
    var open by remember { mutableStateOf<Start?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(workouts) {
        error = try {
            workouts.loadLists()
            null
        } catch (e: ApiError) {
            e
        }
    }

    Page {
        Heading(stringResource(R.string.workout), 32)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            PillButton(stringResource(R.string.start_workout), workouts::start, look = Pill.Red, enabled = starting == null) {
                Icon(painterResource(R.drawable.play), null, Modifier.padding(end = 4.dp).size(20.dp))
            }
            QuietButton(stringResource(R.string.log_past), enabled = starting == null, quiet = true, onClick = workouts::logPast)
        }
        if (workouts.sync.note.isNotEmpty()) Text(workouts.sync.note, color = colours.quiet, style = archivo(14))
        Routines(error, starting, { open = it }) { routine ->
            starting = routine.id
            workouts.launch({}) {
                workouts.start(routine)
                starting = null
            }
        }
        workouts.history?.take(5)?.takeIf { it.isNotEmpty() }?.let { recent ->
            Column(Modifier.panel().padding(start = 20.dp, top = 20.dp, end = 20.dp, bottom = 8.dp)) {
                Heading(stringResource(R.string.recent_workouts), 22, Modifier.padding(bottom = 12.dp))
                recent.forEach { PastRow(it) { open = Start.Past(it.id) } }
            }
        }
    }
    val close = { open = null }
    when (val now = open) {
        null -> {}
        Start.Plans -> PlansSheet(close)
        is Start.Edit -> RoutineEditor(now.routine, close)
        is Start.Past -> PastSheet(now.id, TabName.Workout, close)
    }
}

@Composable
private fun Routines(error: ApiError?, starting: Int?, open: (Start) -> Unit, start: (Routine) -> Unit) {
    val member = LocalMember.current
    val routines = member.workouts.routines
    val isFull = member.workouts.routinesLeft(member.plus) == 0
    Column(Modifier.panel().padding(20.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                Heading(stringResource(R.string.routines), 22)
                Text(stringResource(R.string.routines_about), color = colours.quiet, style = archivo(13))
            }
            if (!isFull && routines != null) PillButton(stringResource(R.string.new_routine), { open(Start.Edit(null)) })
        }
        error?.let { Text(it.text(), Modifier.padding(top = 12.dp), colours.wrong, style = archivo(14)) }
        if (routines == null) {
            if (error == null) Busy()
            return@Column
        }
        if (routines.isEmpty()) Text(stringResource(R.string.routines_none), Modifier.padding(top = 16.dp), colours.quiet, style = archivo(14))
        routines.forEach { routine ->
            HorizontalDivider(Modifier.padding(vertical = 16.dp), color = colours.cardEdge)
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                    Text(routine.name, color = colours.ink, style = archivo(16))
                    Text(routine.summary(), color = colours.quiet, style = archivo(13))
                    if (routine.fromPt) Text(stringResource(R.string.from_pt), color = colours.quiet, style = archivo(13))
                }
                val edit = stringResource(R.string.edit_named, routine.name)
                val label = stringResource(R.string.start_named, routine.name)
                QuietButton(stringResource(R.string.edit), Modifier.semantics { contentDescription = edit }, quiet = true) { open(Start.Edit(routine)) }
                PillButton(
                    stringResource(if (starting == routine.id) R.string.starting else R.string.start), { start(routine) },
                    Modifier.semantics { contentDescription = label }, Pill.Tint, starting == null && routine.exercises.isNotEmpty(),
                )
            }
        }
        if (isFull) Box(Modifier.padding(top = 16.dp)) { PlusNote(stringResource(R.string.more_routines_feature, Routine.FREE)) }
        Box(Modifier.padding(top = 16.dp)) { DashedButton(stringResource(R.string.add_plans)) { open(Start.Plans) } }
    }
}

// Its exercises in a list: the first, and how many more, as its buttons leave a narrow column
@Composable
fun Routine.summary(): String = when (exercises.size) {
    0 -> stringResource(R.string.routine_empty)
    1 -> exercises[0].name
    else -> stringResource(R.string.routine_more, exercises[0].name, exercises.size - 1)
}

private class Removing(val exercise: WorkExercise, val lastSet: Boolean)

// The workout in progress, or a saved one open for changes: the exercise being done is open, one row per set; the
// others a row each
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ActiveWorkout(draft: Draft) {
    val member = LocalMember.current
    val (workouts, settings) = member.workouts to member.settings
    val isEdit = draft.editingId != null
    var openId by rememberSaveable { mutableStateOf<String?>(null) } // the one picked, or the one a tick moved on to
    var shown by remember { mutableIntStateOf(0) } // counts up to scroll to it
    var picking by remember { mutableStateOf(false) }
    var swapping by remember { mutableStateOf<WorkExercise?>(null) }
    var asking by remember { mutableStateOf(false) }
    var discarding by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<Removing?>(null) } // waiting for a yes: it has ticked sets
    var saving by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<Int?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    var note by remember { mutableStateOf("") }
    val scroll = rememberScrollState()
    val reorder = rememberReorder()
    var page by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val places = remember { mutableMapOf<String, LayoutCoordinates>() }
    var bottom by remember { mutableIntStateOf(0) } // the height of the rest bar and note
    val buzz = LocalHapticFeedback.current
    val resources = LocalResources.current
    val restOver = stringResource(R.string.rest_over)
    val open = (draft.exercises.find { it.id == openId } ?: draft.exercises.find { e -> e.sets.any { !it.done } } ?: draft.exercises.firstOrNull())?.id

    fun change(id: String, edit: (WorkExercise) -> WorkExercise) {
        openId = id // stays open: with its last set ticked it isn't the first with one left
        workouts.change { it.withExercise(id, edit) }
    }

    fun show(id: String?) {
        openId = id ?: return
        shown++
    }

    fun tick(id: String, j: Int) {
        val i = draft.exercises.indexOfFirst { it.id == id }
        val exercise = draft.exercises.getOrNull(i) ?: return
        if (exercise.sets[j].done) return change(id) { e -> e.withSet(j) { it.copy(done = false, pr = false) } }
        message = null
        val pr = draft.isPR(i, j)
        val now = System.currentTimeMillis()
        val set = exercise.filled(j, draft.unit, settings.showsRir).copy(done = true, doneAt = now, pr = pr)
        change(id) { e -> e.withSet(j) { set } }
        buzz.performHapticFeedback(if (pr) HapticFeedbackType.LongPress else HapticFeedbackType.Confirm)
        if (pr) {
            val what = if (set.exactKg(draft.unit) == 0.0) resources.getString(R.string.reps_count, set.reps)
            else "${if (exercise.isBodyweight) "+" else ""}${set.weight} ${draft.unit} × ${set.reps}"
            note = resources.getString(R.string.new_pr, exercise.name, what)
        }
        // One typed in afterwards has no rests. In a superset the rest comes after its last exercise
        if (!draft.past && (!exercise.withNext || i + 1 == draft.exercises.size)) {
            val seconds = settings.ownRest(exercise.exerciseId).takeIf { it > 0 } ?: settings.rest
            workouts.change { it.copy(rest = Rest(now, now + seconds * 1000L)) }
        }
        val next = draft.openAfter(i, j)
        if (next != i) show(draft.exercises[next].id)
    }

    fun takeOut(id: String) = workouts.change { now -> now.exercises.indexOfFirst { it.id == id }.let { if (it < 0) now else now.copy(exercises = now.exercises.takeOut(it)) } }

    fun leaveEdit() {
        workouts.stopEditing()
        member.go(workouts.editedFrom)
    }

    fun finish(checked: Boolean = false) {
        when {
            draft.sets.none { it.done } -> message = R.string.tick_one
            !checked && draft.unticked > 0 -> asking = true
            isEdit -> {
                saving = true
                error = null
                workouts.launch({ error = it }) {
                    try {
                        workouts.saveEdit()
                        member.go(workouts.editedFrom)
                    } finally {
                        saving = false
                    }
                }
            }
            workouts.finish() -> member.go(TabName.Home)
            else -> message = R.string.phone_full_finish
        }
    }

    LaunchedEffect(workouts) { // for How to and Swap, which the workout goes on without
        try {
            workouts.loadLibrary()
        } catch (_: ApiError) {
        }
    }
    val toast = workouts.sync.toast
    LaunchedEffect(toast) {
        if (toast.isNotEmpty()) {
            note = toast
            workouts.sync.toast = ""
        }
    }
    // A rest: the screen stays on, as a locked phone wouldn't say when it's over
    val view = LocalView.current
    val ends = draft.rest?.ends ?: 0
    LaunchedEffect(ends) {
        val left = ends - System.currentTimeMillis()
        if (left <= 0) return@LaunchedEffect
        view.keepScreenOn = true
        try {
            delay(left)
            buzz.performHapticFeedback(HapticFeedbackType.LongPress)
            note = restOver
        } finally {
            view.keepScreenOn = false
        }
    }
    LifecycleResumeEffect(Unit) {
        Alerts.showsRest = true
        onPauseOrDispose { Alerts.showsRest = false }
    }
    LaunchedEffect(note) {
        if (note.isNotEmpty()) {
            delay(4000)
            note = ""
        }
    }
    val barSpace = LocalBarSpace.current
    val density = LocalDensity.current
    LaunchedEffect(shown) {
        if (shown == 0) return@LaunchedEffect
        repeat(2) { withFrameNanos {} } // once it's drawn open
        val seen = page?.takeIf { it.isAttached } ?: return@LaunchedEffect
        val card = places[openId]?.takeIf { it.isAttached } ?: return@LaunchedEffect
        val space = with(density) { 16.dp.toPx() }
        val top = seen.localPositionOf(card, Offset.Zero).y - space
        val over = top + card.size.height + 2 * space - (seen.size.height - with(density) { barSpace.toPx() } - bottom)
        if (top < 0 || over > 0) scroll.animateScrollBy(if (top < 0) top else min(top, over))
    }

    Box(Modifier.fillMaxSize(), Alignment.TopCenter) {
        // While typing the page ends above the rest bar, so it can't cover the box being typed in
        Column(
            Modifier.padding(bottom = if (WindowInsets.isImeVisible) with(density) { bottom.toDp() } else 0.dp).onGloballyPositioned { page = it }
                .fillMaxSize().verticalScroll(scroll).wrapContentWidth().widthIn(max = 672.dp).fillMaxWidth()
                .padding(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 96.dp + barSpace),
            Arrangement.spacedBy(16.dp),
        ) {
            Head(workouts, draft)
            if (draft.past) When(draft)
            if (workouts.phoneFull && !isEdit) Text(stringResource(R.string.phone_full_now), color = colours.wrong, style = archivo(14))
            ReorderList(reorder, draft.exercises.map { it.id }, 16.dp, carded = true) {
                val isDragging = reorder.held != null
                val hasHandle = draft.exercises.size > 1
                draft.exercises.forEachIndexed { i, exercise ->
                    key(exercise.id) {
                        Column(Modifier.reorderable(i, reorder).onGloballyPositioned { places[exercise.id] = it }, Arrangement.spacedBy(8.dp)) {
                            Box {
                                if (isDragging) ClosedRow(exercise.name, draft.exercises.groups.any { i in it && it.count() > 1 }, Modifier.padding(start = 16.dp, end = 52.dp))
                                else if (exercise.id == open) ExerciseCard(
                                    exercise, draft, i, hasHandle, { edit -> change(exercise.id, edit) }, { tick(exercise.id, it) },
                                    // Asks first only when it would throw away ticked sets
                                    remove = { if (exercise.isStarted) removing = Removing(exercise, false) else takeOut(exercise.id) },
                                    askToRemove = { removing = Removing(exercise, true) },
                                    swap = { other -> if (other == null) swapping = exercise else show(workouts.swap(exercise.id, other)) },
                                ) else ExerciseRow(exercise, draft.unit, hasHandle) { show(exercise.id) }
                                // Outside of the above, or the one held would be gone the moment the rows close up
                                if (hasHandle) DragHandle(
                                    exercise, exercise.name, draft.exercises, reorder,
                                    Modifier.align(Alignment.TopEnd).padding(top = if (isDragging) 0.dp else if (exercise.id == open) 8.dp else 10.dp, end = 4.dp),
                                    { show(open) },
                                ) { move ->
                                    openId = open // moving another past it doesn't close it
                                    workouts.change { it.copy(exercises = move(it.exercises)) }
                                }
                            }
                            if (exercise.withNext && i + 1 < draft.exercises.size && !isDragging) {
                                Text(stringResource(R.string.superset_below), Modifier.padding(horizontal = 16.dp), colours.ink, style = archivo(13, 600))
                            }
                        }
                    }
                }
            }
            MainButton(stringResource(R.string.add_exercise), true, { picking = true }, outline = true)
            Labelled(R.string.notes) {
                TextBox(
                    draft.notes, stringResource(R.string.notes), { it.take(2000) }, { text -> workouts.change { it.copy(notes = text) } }, Modifier.fillMaxWidth(),
                    keyboard = KeyboardOptions(KeyboardCapitalization.Sentences), lines = 3,
                )
            }
            (message?.let { stringResource(it) } ?: error?.text())?.let { WrongText(it, 14) }
            if (isEdit) SideBySide({ MainButton(stringResource(R.string.cancel), !saving, ::leaveEdit, outline = true) }) {
                MainButton(stringResource(if (saving) R.string.saving else R.string.save_changes), !saving, { finish() })
            } else {
                MainButton(stringResource(R.string.finish), true, { finish() })
                QuietButton(stringResource(R.string.discard_workout), Modifier.align(Alignment.CenterHorizontally)) { discarding = true }
            }
        }
        Bottom(
            draft.rest, note,
            Modifier.align(Alignment.BottomCenter).padding(bottom = if (WindowInsets.isImeVisible) 0.dp else barSpace).onSizeChanged { bottom = it.height },
        ) { rest -> workouts.change { it.copy(rest = rest) } }
    }

    if (picking) ExercisePicker(stringResource(R.string.add_exercise), stringResource(R.string.add_to_workout), { picking = false }) { show(workouts.add(it)) }
    swapping?.let { old ->
        ExercisePicker(stringResource(R.string.swap_named, old.name), stringResource(R.string.swap_to_this), { swapping = null }, old.exerciseId) { show(workouts.swap(old.id, it)) }
    }
    if (asking) Confirm(
        stringResource(R.string.unticked_title), pluralStringResource(R.plurals.unticked_body, draft.unticked, draft.unticked),
        stringResource(R.string.finish_anyway), { finish(checked = true) },
    ) { asking = false }
    if (discarding) Confirm(stringResource(R.string.discard_title), stringResource(R.string.discard_body), stringResource(R.string.discard), workouts::discard) { discarding = false }
    removing?.let { now ->
        Confirm(
            stringResource(R.string.remove_named, now.exercise.name), stringResource(if (now.lastSet) R.string.remove_last_body else R.string.remove_body),
            stringResource(if (now.lastSet) R.string.remove_exercise else R.string.remove), { takeOut(now.exercise.id) },
        ) { removing = null }
    }
}

// Typed in afterwards, or a saved one being changed: when it was and how long, not a clock
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun When(draft: Draft) = Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
    val workouts = LocalMember.current.workouts
    val at = Instant.ofEpochMilli(draft.startedAt).atZone(ZoneId.systemDefault())
    var picking by remember { mutableStateOf<Int?>(null) } // the label of what's being picked
    fun move(day: LocalDate, time: LocalTime) = workouts.moveTo(day.atTime(time).atZone(at.zone).toInstant().toEpochMilli())

    @Composable
    fun box(label: Int, text: String, modifier: Modifier) = Column(modifier) {
        Labelled(label) {
            val said = stringResource(label)
            Box(
                Modifier.boxed().clickable(role = Role.Button) { picking = label }.semantics { contentDescription = said }.heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 8.dp),
                Alignment.CenterStart,
            ) { Text(text, color = colours.ink, maxLines = 1, style = archivo(16)) }
        }
    }
    box(R.string.date, at.toLocalDate().let { it.text(if (it.isFar) "dMMMy" else "EEEdMMM") }, Modifier.weight(1.4f))
    box(R.string.time, DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(Words.locale).format(at), Modifier.weight(1f))
    FormBox(stringResource(R.string.minutes_label), draft.minutes, BoxKind.Digits(4), null, Modifier.weight(0.9f)) { text -> workouts.change { it.copy(minutes = text) } }
    when (picking) {
        R.string.date -> DateSheet(at.toLocalDate(), LocalDate.now(), { picking = null }) { move(it, at.toLocalTime()) }
        R.string.time -> FittedSheet({ picking = null }) { close ->
            val time = rememberTimePickerState(at.hour, at.minute, DateFormat.is24HourFormat(LocalContext.current))
            TimePicker(
                time, Modifier.align(Alignment.CenterHorizontally),
                TimePickerDefaults.colors(
                    clockDialColor = colours.inset, clockDialUnselectedContentColor = colours.ink, clockDialSelectedContentColor = Color.White, selectorColor = plateRed,
                    periodSelectorBorderColor = colours.fieldEdge, periodSelectorSelectedContainerColor = colours.ink, periodSelectorSelectedContentColor = colours.onInk,
                    periodSelectorUnselectedContentColor = colours.quiet, timeSelectorSelectedContainerColor = colours.ink, timeSelectorSelectedContentColor = colours.onInk,
                    timeSelectorUnselectedContainerColor = colours.muted, timeSelectorUnselectedContentColor = colours.ink,
                ),
            )
            MainButton(stringResource(R.string.done), true, {
                move(at.toLocalDate(), LocalTime.of(time.hour, time.minute))
                close {}
            })
        }
    }
}

// The time now, again each second
@Composable
private fun now(): Long = produceState(System.currentTimeMillis()) {
    while (true) {
        delay(1000 - value % 1000)
        value = System.currentTimeMillis()
    }
}.value

@Composable
private fun Head(workouts: Workouts, draft: Draft) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val big = archivo(24, 700, 75f)
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        val label = stringResource(R.string.workout_name)
        TextBox(
            draft.name, label, { it.take(200) }, { name -> workouts.change { it.copy(name = name) } }, Modifier.weight(1f), label, big,
            KeyboardOptions(KeyboardCapitalization.Sentences), plainLook = true,
        )
        if (!draft.past) Elapsed(draft.startedAt, big)
    }
    val sets = draft.sets
    val done = sets.count { it.done }
    if (!draft.past && sets.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).height(6.dp).background(colours.muted, CircleShape)) {
            Box(Modifier.fillMaxWidth(done / sets.size.toFloat()).fillMaxHeight().background(plateRed, CircleShape))
        }
        Text(stringResource(R.string.sets_done, done, sets.size), color = colours.quiet, style = archivo(13))
    }
}

@Composable
private fun Elapsed(since: Long, style: TextStyle) {
    val time = clock((now() - since) / 1000)
    val label = stringResource(R.string.workout_time, time)
    Text(time, Modifier.clearAndSetSemantics { contentDescription = label }, colours.ink, style = style.figures())
}

// The last thing worth saying, and the rest running
@Composable
private fun Bottom(rest: Rest?, note: String, modifier: Modifier, change: (Rest?) -> Unit) = Column(
    modifier.padding(16.dp, 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally,
) {
    if (note.isNotEmpty()) Text(
        note,
        Modifier.background(plateRed, CircleShape).padding(horizontal = 20.dp, vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
        Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, style = archivo(15, 700, 75f),
    )
    if (rest != null) {
        val now = now()
        if (rest.ends > now) CapText(1.3f) { RestBar(rest, now, change) }
    }
}

// One line in the space there is, however large the phone's text
@Composable
fun CapText(most: Float, content: @Composable () -> Unit) {
    val now = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(now.density, min(now.fontScale, most)), content = content)
}

@Composable
private fun RestBar(rest: Rest, now: Long, change: (Rest?) -> Unit) = Row(
    Modifier.shadow(8.dp, CircleShape).background(colours.ink, CircleShape).padding(start = 12.dp, top = 4.dp, end = 4.dp, bottom = 4.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    val left = rest.ends - now
    val track = colours.onInk.copy(alpha = 0.12f)
    Canvas(Modifier.size(28.dp)) {
        val line = 4.dp.toPx()
        val box = Size(size.width - line, size.height - line)
        val at = Offset(line / 2, line / 2)
        drawArc(track, 0f, 360f, false, at, box, style = Stroke(line))
        drawArc(plateRed, -90f, 360 * min(1f, left / (rest.ends - rest.from).toFloat()), false, at, box, style = Stroke(line, cap = StrokeCap.Round))
    }
    val time = clock((left / 1000.0).roundToInt().toLong())
    val label = stringResource(R.string.rest_left, time)
    Text(
        time, Modifier.widthIn(min = 64.dp).clearAndSetSemantics { contentDescription = label }, colours.onInk, textAlign = TextAlign.Center,
        style = archivo(22, 700, 75f).figures(),
    )
    @Composable
    fun button(text: Int, spoken: Int, by: Long) {
        val said = stringResource(spoken)
        TextButton(
            { change(rest.copy(ends = rest.ends + by)) }, Modifier.heightIn(min = 48.dp).semantics { contentDescription = said },
            colors = ButtonDefaults.textButtonColors(contentColor = colours.onInk), contentPadding = PaddingValues(horizontal = 10.dp),
        ) { Text(stringResource(text), style = archivo(14, 600)) }
    }
    button(R.string.rest_less, R.string.rest_less_spoken, -15_000)
    button(R.string.rest_more, R.string.rest_more_spoken, 15_000)
    Surface({ change(null) }, shape = CircleShape, color = colours.onInk, contentColor = colours.ink) {
        Box(Modifier.heightIn(min = 48.dp).padding(horizontal = 16.dp), Alignment.Center) { Text(stringResource(R.string.skip), style = archivo(14, 600)) }
    }
}
