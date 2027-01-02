package com.jetthomas.repnetic

import android.text.format.DateFormat
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

// A day as the phone writes it. skeleton: what of it, like "EEEdMMM"
fun LocalDate.text(skeleton: String): String = DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(Words.locale, skeleton), Words.locale).format(this)

// "52 min", "1 h 5 min"
@Composable
fun length(seconds: Int): String {
    val min = (seconds / 60.0).roundToInt()
    return when {
        seconds < 30 -> stringResource(R.string.under_a_minute)
        min < 60 -> stringResource(R.string.minutes, min)
        min % 60 == 0 -> stringResource(R.string.hours, min / 60)
        else -> stringResource(R.string.hours_minutes, min / 60, min % 60)
    }
}

// A workout done, in a list
@Composable
fun PastRow(workout: PastWorkout, open: () -> Unit) {
    HorizontalDivider(color = colours.cardEdge)
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open).heightIn(min = 72.dp).padding(vertical = 12.dp),
        Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
            Text(workout.name, color = colours.ink, style = archivo(16, 600))
            Text(dayOf(workout.date).text("EEEdMMM"), color = colours.quiet, style = archivo(13))
        }
        val sets = pluralStringResource(R.plurals.sets, workout.sets, workout.sets)
        val seconds = workout.durationSec ?: 0
        Text(
            if (seconds < 30) sets else stringResource(R.string.sets_in, sets, length(seconds)),
            color = colours.quiet, textAlign = TextAlign.End, style = archivo(15).figures(),
        )
    }
}

// A finished workout: what was done, and what can be done with it. leave: closes the sheet it was opened from too
@Composable
fun PastSheet(id: Int, from: TabName, onClose: () -> Unit, back: Int = R.string.done, leave: () -> Unit = {}) {
    val member = LocalMember.current
    val workouts = member.workouts
    var workout by remember { mutableStateOf<WorkoutDetail?>(null) }
    var tries by remember { mutableIntStateOf(0) }
    var showsMenu by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var exporting by remember { mutableStateOf(false) }
    var note by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val inProgress = stringResource(R.string.in_progress_first)
    val saved = stringResource(R.string.saved_as_routine)
    val needsPlus = stringResource(R.string.part_of_plus, stringResource(R.string.more_routines_feature, Routine.FREE))
    val noPicture = stringResource(R.string.no_picture)
    LaunchedEffect(workouts) { fails(workouts::loadLibrary) } // the muscles, for the picture
    LaunchedEffect(id, tries) {
        error = null
        try {
            workout = workouts.detail(id)
        } catch (e: ApiError) {
            error = e
        }
    }

    FormSheet(onClose, false, foot = { close ->
        SideBySide({ MainButton(stringResource(back), true, { close {} }, outline = true) }) {
            MainButton(stringResource(if (busy) R.string.starting else R.string.do_again), workout != null && !busy, {
                if (workouts.draft != null) note = inProgress else workout?.let {
                    busy = true
                    workouts.launch({}) {
                        workouts.repeat(it)
                        close {
                            leave()
                            member.go(TabName.Workout)
                        }
                    }
                }
            })
        }
    }) { close ->
        val now = workout
        if (now != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                    Text(dayOf(now.date).text("EEEEdMMMM"), color = colours.quiet, style = archivo(14))
                    Heading(now.name, 30)
                }
                val label = stringResource(R.string.more)
                Box {
                    IconButton({ showsMenu = true }, Modifier.offset(x = 12.dp).semantics { contentDescription = label }) { Icon(painterResource(R.drawable.more), null, tint = colours.quiet) }
                    if (exporting) ExportImage(now.name, now.name, {
                        exporting = false
                        error = if (it) null else ApiError(null, noPicture)
                    }) { WorkoutPicture(now, workouts.library) }
                }
            }
            note?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.ink, style = archivo(14)) }
            Done(now)
        } else if (error == null) {
            val loading = stringResource(R.string.loading)
            Column(Modifier.clearAndSetSemantics { contentDescription = loading }, Arrangement.spacedBy(16.dp)) {
                Grey(14.dp, Modifier.width(140.dp))
                Grey(32.dp, Modifier.width(180.dp))
                Grey(48.dp)
                Grey(160.dp, radius = 16.dp)
            }
        }
        error?.let { WrongText(it.text(), 14) }
        if (now == null && error != null) PillButton(stringResource(R.string.try_again), { tries++ })

        if (showsMenu && now != null) MenuSheet(now.name, listOf(
            MenuAction(stringResource(R.string.save_as_routine)) {
                error = null
                note = null
                if (workouts.routinesLeft(member.plus) == 0) note = needsPlus else workouts.launch({ error = it }) {
                    workouts.saveRoutine(now.asRoutine.copy(clientId = newId()))
                    note = saved
                }
            },
            MenuAction(stringResource(R.string.export_image)) { exporting = true },
            MenuAction(stringResource(R.string.edit)) {
                workouts.edit(now, from)
                close {
                    leave()
                    member.go(TabName.Workout)
                }
            },
            MenuAction(stringResource(R.string.delete), danger = true) { asking = true },
        ), { showsMenu = false })
        if (asking) Confirm(stringResource(R.string.delete_title), stringResource(R.string.delete_body), stringResource(R.string.delete), {
            workouts.launch({ error = it }) {
                workouts.delete(id)
                close {}
            }
        }) { asking = false }
    }
}

@Composable
private fun ColumnScope.Done(workout: WorkoutDetail) {
    val unit = LocalMember.current.settings.unit
    var charted by rememberSaveable { mutableStateOf<Int?>(null) } // the exercise whose progress shows
    Figures(workout.figures(unit))
    if (!workout.notes.isNullOrEmpty()) Column(Modifier.group().padding(horizontal = 16.dp, vertical = 14.dp), Arrangement.spacedBy(4.dp)) {
        Text(stringResource(R.string.notes), color = colours.quiet, style = archivo(13))
        Text(workout.notes, color = colours.ink, style = archivo(15))
    }
    workout.exercises.forEachIndexed { i, exercise ->
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.group().animateContentSize().padding(horizontal = 16.dp, vertical = 14.dp), Arrangement.spacedBy(6.dp)) {
                val isCharted = charted == exercise.exerciseId
                Row(Modifier.padding(bottom = 2.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    Heading(exercise.name, 18, Modifier.weight(1f))
                    val label = stringResource(R.string.progress_of, exercise.name)
                    val state = stringResource(if (isCharted) R.string.open else R.string.closed)
                    PillButton(stringResource(R.string.progress), { charted = if (isCharted) null else exercise.exerciseId }, Modifier.semantics {
                        contentDescription = label
                        stateDescription = state
                    })
                }
                if (isCharted) {
                    ExerciseProgress(exercise.exerciseId, unit)
                    HorizontalDivider(Modifier.padding(vertical = 8.dp), color = colours.cardEdge)
                }
                exercise.sets.forEachIndexed { j, set -> PastSet("${j + 1}.", set, unit) }
                if (!exercise.notes.isNullOrEmpty()) Text(exercise.notes, color = colours.quiet, style = archivo(14))
            }
            if (exercise.supersetWithNext && i + 1 < workout.exercises.size) {
                Text(stringResource(R.string.superset_below), Modifier.padding(horizontal = 16.dp), colours.ink, style = archivo(13, 600))
            }
        }
    }
}

// With Plus, the best in each workout that had it
@Composable
private fun ExerciseProgress(exerciseId: Int, unit: WeightUnit) {
    val member = LocalMember.current
    val list = member.stats.progress[exerciseId]
    var failed by remember { mutableStateOf(false) }
    suspend fun load() {
        failed = fails { member.stats.loadProgress(exerciseId) }
    }
    LaunchedEffect(exerciseId) { if (member.plus) load() }
    if (!member.plus) Text(stringResource(R.string.progress_charts_plus), color = colours.quiet, style = archivo(14))
    else if (list != null) {
        if (list.size < 3) Text(stringResource(R.string.log_this_in_3), color = colours.quiet, style = archivo(14)) else BestBars(list, unit)
    } else if (failed) LoadFailed(R.string.chart_failed, ::load) else Grey(238.dp, radius = 12.dp)
}

// One set of a past workout. mark: its number, in `room` for the widest of them
@Composable
fun PastSet(mark: String, set: SentSet, unit: WeightUnit, modifier: Modifier = Modifier, room: Dp = 18.dp) = Row(modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(10.dp)) {
    // A bodyweight set's load is the body weight plus what was added
    val kg = set.weightKg + (set.bodyWeightKg ?: 0.0)
    Text(mark, Modifier.alignByBaseline().widthIn(min = room), colours.quiet, style = archivo(16).figures())
    Text(
        if (kg > 0) "${plain(unit.fromKg(kg))} $unit × ${set.reps}" else pluralStringResource(R.plurals.reps_done, set.reps, set.reps),
        Modifier.alignByBaseline(), colours.ink, style = archivo(16).figures(),
    )
    Text(
        listOfNotNull(
            set.type?.let { stringResource(it.title) },
            set.side?.let { stringResource(if (it == "L") R.string.left else R.string.right) },
            set.bodyWeightKg?.let { if (set.weightKg > 0) stringResource(R.string.body_weight_plus, plain(unit.fromKg(set.weightKg))) else stringResource(R.string.body_weight_only) },
            set.rir?.let { stringResource(R.string.rir_count, it) },
        ).joinToString("   "),
        Modifier.weight(1f).alignByBaseline(), colours.quiet, style = archivo(13).figures(),
    )
}

// Every day trained, a month at a time. A tap on one shows its workouts under the month
@Composable
fun CalendarSheet(onClose: () -> Unit) {
    val workouts = LocalMember.current.workouts
    var month by remember { mutableStateOf(YearMonth.now()) }
    var picked by remember { mutableStateOf<LocalDate?>(null) }
    var reading by remember { mutableStateOf<Int?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val history = workouts.history.orEmpty()
    val trained = workouts.days ?: history.map { dayOf(it.date) }.toSet()
    val today = LocalDate.now()
    // Further back than what has loaded: page after page, until its workouts are here
    LaunchedEffect(picked) {
        val day = picked ?: return@LaunchedEffect
        try {
            while (workouts.hasMore && workouts.history.orEmpty().none { dayOf(it.date) < day }) workouts.loadOlder()
        } catch (e: ApiError) {
            error = e
        }
    }

    fun go(by: Long) {
        month = month.plusMonths(by)
        picked = null
        error = null
    }

    FittedSheet(onClose) { close ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            val (before, after) = stringResource(R.string.previous_month) to stringResource(R.string.next_month)
            PillButton(stringResource(R.string.prev), { go(-1) }, Modifier.semantics { contentDescription = before }, enabled = trained.any { it < month.atDay(1) })
            Column(Modifier.weight(1f).semantics(mergeDescendants = true) { heading() }, Arrangement.spacedBy(2.dp), Alignment.CenterHorizontally) {
                val count = trained.count { YearMonth.from(it) == month }
                Text(month.atDay(1).text("MMMMy"), color = colours.ink, style = archivo(17, 600))
                Text(pluralStringResource(R.plurals.days_trained, count, count), color = colours.quiet, style = archivo(13))
            }
            PillButton(stringResource(R.string.next), { go(1) }, Modifier.semantics { contentDescription = after }, enabled = month < YearMonth.from(today))
        }
        CapText(1.4f) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(Modifier.clearAndSetSemantics {}) {
                    Week.days().forEach { Text(it.text("EEE"), Modifier.weight(1f).padding(bottom = 4.dp), colours.quiet, maxLines = 1, textAlign = TextAlign.Center, style = archivo(12, 600)) }
                }
                // Always six rows, so the sheet keeps one height and Prev and Next stay put
                val cells = Week.month(month)
                for (week in 0..5) Row {
                    for (i in week * 7 until week * 7 + 7) Box(Modifier.weight(1f).height(44.dp), Alignment.Center) {
                        cells.getOrNull(i)?.let { day ->
                            DayCell(day, day in trained, day == today, day == picked) {
                                error = null
                                picked = day.takeIf { it != picked }
                            }
                        }
                    }
                }
            }
        }
        Column(Modifier.fillMaxWidth().heightIn(min = 72.dp)) {
            error?.let { WrongText(it.text(), 14) }
            val list = history.filter { dayOf(it.date) == picked }
            if (picked == null) Text(stringResource(R.string.tap_red_day), color = colours.quiet, style = archivo(13))
            else if (list.isEmpty() && error == null) Busy()
            list.forEach { PastRow(it) { reading = it.id } }
        }
        MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
    }
    reading?.let { PastSheet(it, TabName.Home, { reading = null }, R.string.back_to_calendar, onClose) }
}

@Composable
private fun DayCell(day: LocalDate, trained: Boolean, isToday: Boolean, isPicked: Boolean, pick: () -> Unit) {
    val label = stringResource(R.string.day_trained, day.text("dMMMM"))
    val ink = colours.ink
    Box(
        Modifier.size(44.dp).drawBehind { if (isPicked) drawCircle(ink, size.minDimension / 2 + 3.dp.toPx(), style = Stroke(2.dp.toPx())) }.clip(CircleShape)
            .background(if (trained) plateRed else if (isToday) ink else Color.Transparent)
            .then(if (trained) Modifier.selectable(isPicked, role = Role.Button, onClick = pick).semantics { contentDescription = label } else Modifier),
        Alignment.Center,
    ) {
        Text(
            "${day.dayOfMonth}", Modifier.clearAndSetSemantics {}, if (trained) Color.White else if (isToday) colours.onInk else ink,
            style = archivo(16, if (trained || isToday) 700 else 400),
        )
    }
}
