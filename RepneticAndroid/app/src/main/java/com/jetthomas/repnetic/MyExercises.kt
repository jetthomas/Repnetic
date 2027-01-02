package com.jetthomas.repnetic

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

private const val FREE = 5 // as many as a free member adds; the API checks it too. More already made stay editable

// The member's own exercises, which only they see
@Composable
fun MyExercises(back: () -> Unit) {
    val member = LocalMember.current
    val workouts = member.workouts
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    var editing by remember { mutableStateOf<LibraryExercise?>(null) }
    var adding by remember { mutableStateOf(false) }
    LaunchedEffect(workouts) {
        try {
            workouts.loadLibrary()
        } catch (e: ApiError) {
            error = e
        }
        loading = false
    }
    val mine = workouts.library.filter { it.mine }
    SubPage(R.string.my_exercises, back, R.string.back_to_workouts) {
        Text(stringResource(R.string.my_exercises_more), color = colours.quiet, style = archivo(14))
        if (mine.isNotEmpty()) RowsCard(mine.map { e -> { OpenRow(e.name, (listOfNotNull(e.equipment) + e.primaryMuscles).joinToString(transform = ::named).capitalizedFirst) { editing = e } } })
        else if (loading) Grey(64.dp, radius = 16.dp)
        else if (error == null) Text(stringResource(R.string.my_exercises_none), color = colours.ink, style = archivo(15))
        error?.let { WrongText(it.text(), 14) }
        if (!member.plus && mine.size >= FREE) Box(Modifier.panel().padding(20.dp)) { PlusNote(stringResource(R.string.more_exercises_feature, FREE)) }
        else MainButton(stringResource(R.string.add_exercise), !loading || mine.isNotEmpty(), { adding = true }, outline = true)
    }
    if (adding) ExerciseForm(null) { adding = false }
    editing?.let { ExerciseForm(it) { editing = null } }
}

private val equipments = listOf("bands", "barbell", "body only", "cable", "dumbbell", "e-z curl bar", "exercise ball", "foam roll", "kettlebells", "machine", "medicine ball", "other")

// Adds one, or changes `exercise`
@Composable
private fun ExerciseForm(exercise: LibraryExercise?, onClose: () -> Unit) {
    val workouts = LocalMember.current.workouts
    val saving = rememberSaving()
    var name by remember { mutableStateOf(exercise?.name.orEmpty()) }
    var equipment by remember { mutableStateOf(exercise?.equipment.orEmpty()) }
    var main by remember { mutableStateOf(exercise?.primaryMuscles.orEmpty()) }
    var also by remember { mutableStateOf(exercise?.secondaryMuscles.orEmpty()) }
    var picking by remember { mutableStateOf<Boolean?>(null) } // true: the main muscles
    var tried by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var shut by remember { mutableStateOf({}) }
    FormSheet(onClose, saving.busy, fits = true, foot = { close ->
        shut = { close {} }
        SideBySide({ MainButton(stringResource(R.string.cancel), !saving.busy, { close {} }, outline = true) }) {
            MainButton(stringResource(if (saving.busy) R.string.saving else if (exercise == null) R.string.add_exercise else R.string.save_changes), !saving.busy, {
                tried = true
                if (name.isNotBlank()) saving.run {
                    workouts.saveMine(NewExercise(name, equipment.ifEmpty { null }, main, also), exercise?.id)
                    close {}
                }
            })
        }
    }) {
        SheetTitle(stringResource(if (exercise == null) R.string.add_exercise else R.string.edit_exercise), if (exercise == null) stringResource(R.string.only_you_see) else null)
        FormBox(stringResource(R.string.name), name, BoxKind.Words(100), Check(R.string.exercise_name_missing.takeIf { name.isBlank() }), tried = tried) { name = it }
        Labelled(R.string.equipment) {
            PickButton(stringResource(R.string.equipment), listOf("" to stringResource(R.string.none)) + equipments.map { it to named(it).capitalizedFirst }, equipment, boxed = true) { equipment = it }
        }
        Muscles(R.string.main_muscles, main) { picking = true }
        Muscles(R.string.secondary_muscles, also) { picking = false }
        saving.error?.let { WrongText(it.text(), 14) }
        if (exercise != null) Box(Modifier.offset(x = (-12).dp)) { SmallButton(stringResource(R.string.delete_exercise), colours.wrong, enabled = !saving.busy) { asking = true } }
    }
    picking?.let { isMain ->
        MuscleSheet(
            if (isMain) R.string.main_muscles else R.string.secondary_muscles, if (isMain) main else also, if (isMain) also else main, if (isMain) R.string.secondary_short else R.string.main_short, { picking = null },
        ) { if (isMain) main = it else also = it }
    }
    if (asking && exercise != null) Confirm(stringResource(R.string.delete_named, exercise.name), stringResource(R.string.delete_exercise_body), stringResource(R.string.delete), {
        saving.run {
            workouts.deleteMine(exercise.id)
            shut()
        }
    }) { asking = false }
}

@Composable
private fun Muscles(label: Int, picked: List<String>, open: () -> Unit) = Labelled(label) {
    val words = if (picked.isEmpty()) stringResource(R.string.none) else picked.joinToString(transform = ::named).capitalizedFirst
    val spoken = stringResource(label)
    Row(
        Modifier.boxed().clickable(role = Role.DropdownList, onClick = open).semantics { contentDescription = spoken }.heightIn(min = 48.dp).padding(12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
    ) {
        Text(words, Modifier.weight(1f), colours.ink, style = archivo(16))
        Icon(painterResource(R.drawable.down), null, Modifier.size(20.dp), colours.quiet)
    }
}

// As many muscles as it works. One in the exercise's other list is `taken`, as the API takes each once
@Composable
private fun MuscleSheet(title: Int, picked: List<String>, taken: List<String>, takenBy: Int, onClose: () -> Unit, onPick: (List<String>) -> Unit) =
    FormSheet(onClose, false, foot = { close -> MainButton(stringResource(R.string.done), true, { close {} }) }) {
        SheetTitle(stringResource(title))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Muscle.all.forEach { muscle ->
                val on = muscle in picked
                val isTaken = muscle in taken
                val shape = RoundedCornerShape(12.dp)
                Row(
                    Modifier.fillMaxWidth().alpha(if (isTaken) 0.5f else 1f).clip(shape).background(colours.muted).border(1.dp, if (on) colours.ink else colours.cardEdge, shape)
                        .toggleable(on, !isTaken, Role.Checkbox) { onPick(if (on) picked - muscle else picked + muscle) }.heightIn(min = 48.dp).padding(horizontal = 16.dp),
                    Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
                ) {
                    Text(named(muscle).capitalizedFirst, Modifier.weight(1f), colours.ink, style = archivo(16, 500))
                    if (isTaken) Text(stringResource(takenBy), color = colours.quiet, style = archivo(14))
                    if (on) Icon(painterResource(R.drawable.tick), null, Modifier.size(18.dp), colours.ink)
                }
            }
        }
    }
