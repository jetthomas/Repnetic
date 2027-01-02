package com.jetthomas.repnetic

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import kotlin.math.min

// The exact name, then names starting with it, then the rest. swapping: the exercise being swapped, left out. Then the
// ones mainly for the muscle come first: an ab roller works the shoulders too
fun search(library: List<LibraryExercise>, text: String, muscle: String, swapping: Int? = null): List<LibraryExercise> {
    val words = text.trim().lowercase()
    return library.filter { it.id != swapping && words in it.name.lowercase() && (muscle.isEmpty() || muscle in it.primaryMuscles || muscle in it.secondaryMuscles) }
        .sortedBy { if (swapping == null || muscle in it.primaryMuscles) 0 else 1 }
        .sortedBy { if (words.isEmpty() || it.name.lowercase() == words) 0 else if (it.name.lowercase().startsWith(words)) 1 else 2 }
}

// The exercise library, to pick one from. Searched on the phone, so it works with no signal. With Plus, how to do one
// can be read first, and `add` is the button under its steps. swapping: its muscle is shown first, without it.
// sharedOnly: for a client, who can't see this member's own exercises
@Composable
fun ExercisePicker(title: String, add: String, onClose: () -> Unit, swapping: Int? = null, sharedOnly: Boolean = false, onPick: (LibraryExercise) -> Unit) {
    val member = LocalMember.current
    val workouts = member.workouts
    val library = remember(workouts.library, sharedOnly) { workouts.library.filter { !sharedOnly || !it.mine } }
    var text by rememberSaveable { mutableStateOf("") }
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    val muscle = picked ?: library.find { it.id == swapping }?.primaryMuscles?.firstOrNull().orEmpty()
    var recentIds by remember { mutableStateOf(emptyList<Int>()) }
    var reading by remember { mutableStateOf<LibraryExercise?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(workouts) {
        try {
            workouts.loadLibrary()
        } catch (e: ApiError) {
            error = e
        }
    }
    LaunchedEffect(workouts) { recentIds = workouts.recentExercises() }

    Sheet(onClose) { close ->
        val pick = { exercise: LibraryExercise -> close { onPick(exercise) } }
        val read = { exercise: LibraryExercise -> reading = exercise }
        Column(Modifier.fillMaxSize().padding(horizontal = 20.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Heading(title, 22, Modifier.weight(1f))
                PillButton(stringResource(R.string.close), { close {} })
            }
            Row(Modifier.padding(vertical = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                val label = stringResource(R.string.search_exercises)
                TextBox(text, label, { it }, { text = it }, Modifier.weight(1f), label, keyboard = KeyboardOptions(imeAction = ImeAction.Done))
                PickButton(
                    stringResource(R.string.muscle),
                    listOf("" to stringResource(R.string.all_muscles)) +
                        library.flatMap { it.primaryMuscles }.distinct().sorted().map { it to named(it).capitalizedFirst },
                    muscle,
                ) { picked = it }
            }
            ErrorMessage(error)
            val found = remember(library, text, muscle) { search(library, text, muscle, swapping) }
            val recent = if (text.isEmpty() && muscle.isEmpty()) recentIds.mapNotNull { id -> library.find { it.id == id && id != swapping } } else emptyList()
            LazyColumn(Modifier.weight(1f)) {
                if (recent.isNotEmpty()) {
                    item { Group(R.string.recent) }
                    items(recent) { ExerciseChoice(it, member.plus, read, pick) }
                    item { Group(R.string.all_exercises) }
                }
                if (library.isEmpty()) {
                    if (error == null) item { Busy() }
                } else if (found.isEmpty()) {
                    item { Text(stringResource(R.string.no_matches), Modifier.padding(vertical = 16.dp), colours.quiet, style = archivo(15)) }
                }
                items(found, key = { it.id }) { ExerciseChoice(it, member.plus, read, pick) }
            }
        }
        reading?.let { exercise ->
            FormSheet({ reading = null }, false, foot = { back ->
                SideBySide({ MainButton(stringResource(R.string.back_to_list), true, { back {} }, outline = true) }) { MainButton(add, true, { back { pick(exercise) } }) }
            }) {
                SheetTitle(exercise.name)
                HowToSteps(exercise)
            }
        }
    }
}

@Composable
private fun Group(text: Int) = Text(stringResource(text), Modifier.padding(top = 16.dp).semantics { heading() }, colours.quiet, style = archivo(13, 600))

@Composable
private fun ExerciseChoice(exercise: LibraryExercise, plus: Boolean, read: (LibraryExercise) -> Unit, onPick: (LibraryExercise) -> Unit) = Column {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(
            Modifier.weight(1f).clickable(role = Role.Button) { onPick(exercise) }.heightIn(min = 64.dp).padding(vertical = 8.dp), Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
        ) {
            Text(exercise.name, color = colours.ink, style = archivo(16))
            Text((exercise.primaryMuscles + listOfNotNull(exercise.equipment)).joinToString(transform = ::named), color = colours.quiet, style = archivo(13))
        }
        if (plus && exercise.howTo) {
            val label = stringResource(R.string.how_to_do, exercise.name)
            QuietButton(stringResource(R.string.how_to), Modifier.semantics { contentDescription = label }, quiet = true) { read(exercise) }
        }
    }
    HorizontalDivider(color = colours.cardEdge)
}
