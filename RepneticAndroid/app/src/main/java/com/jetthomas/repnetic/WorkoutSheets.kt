package com.jetthomas.repnetic

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.min

// The bar of an exercise, to load: a tap on a plate takes it off, one below adds it to each side, and the weight
// follows. A weight typed loads the plates for it. use null: only to look at
@Composable
fun PlateSheet(weight: String, onBar: List<Double>, unit: WeightUnit, onClose: () -> Unit, use: ((Double, List<Double>) -> Unit)?) {
    val settings = LocalMember.current.settings
    var target by remember { mutableStateOf(weight) }
    var side by remember { mutableStateOf(onBar) }
    // Both kept on this phone, for the pictures of the bar everywhere
    var bar by remember { mutableDoubleStateOf(settings.bar(unit)) }
    var top by remember { mutableDoubleStateOf(settings.topPlate(unit)) }
    val isTyped = (target.toDoubleOrNull() ?: 0.0) > 0
    val total = loaded(side, bar)
    val most = unit.fromKg(1000.0)
    val tooHeavy = total > most

    fun fewest(text: String) = platesEachSide(text.toDoubleOrNull() ?: 0.0, bar, unit.plates.filter { it <= top })
    fun load(next: List<Double>) {
        side = next
        target = plain(loaded(next, bar))
    }

    FittedSheet(onClose) { close ->
        SheetTitle(stringResource(R.string.plates))
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            FormBox(stringResource(R.string.lifted_weight_in, unit.name), target, BoxKind.Decimal, null, Modifier.weight(1f)) {
                target = it
                side = fewest(it)
            }
            Column(Modifier.weight(1f)) {
                Labelled(R.string.bar) {
                    PickButton(stringResource(R.string.bar), unit.bars.map { it to "${plain(it)} $unit" }, bar, boxed = true) {
                        settings.setBar(it, unit)
                        bar = it
                        if (isTyped) load(side)
                    }
                }
            }
        }
        Barbell(side, unit, Modifier.wide(20.dp)) { i -> load(side.filterIndexed { k, _ -> k != i }) }
        // "Each side: 25, 5", and what it makes when that isn't the weight typed
        val plates = if (side.isEmpty()) stringResource(R.string.just_the_bar) else stringResource(R.string.each_side_list, side.joinToString(transform = ::plain))
        Text(
            when {
                !isTyped -> stringResource(R.string.type_for_plates)
                tooHeavy -> stringResource(R.string.weight_wrong, plain(most), unit.name)
                total == target.toDoubleOrNull() -> plates
                else -> plates + (if (side.isEmpty()) " " else ". ") + stringResource(R.string.closest_plates, "${plain(total)} $unit")
            },
            color = if (tooHeavy) colours.wrong else colours.quiet, style = archivo(14),
        )
        Labelled(R.string.add_each_side) {
            CapText(1.3f) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    unit.plates.filter { it <= top }.forEach { plate ->
                        val fits = total + 2 * plate <= most
                        val label = stringResource(R.string.add_named, "${plain(plate)} $unit")
                        Box(
                            Modifier.weight(1f).alpha(if (fits) 1f else 0.5f).group().clickable(fits, role = Role.Button) { load((side + plate).sortedDescending()) }
                                .clearAndSetSemantics { contentDescription = label }.heightIn(min = 48.dp),
                            Alignment.Center,
                        ) { Text(plain(plate), color = colours.ink, maxLines = 1, softWrap = false, style = archivo(15, 600)) }
                    }
                }
            }
        }
        Labelled(R.string.biggest_plate) {
            PickButton(stringResource(R.string.biggest_plate), unit.plates.map { it to "${plain(it)} $unit" }, top, boxed = true) {
                settings.setTopPlate(it, unit)
                top = it
                if (side.any { plate -> plate > it }) side = fewest(target)
            }
        }
        if (use == null) MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
        else SideBySide({ MainButton(stringResource(R.string.cancel), true, { close {} }, outline = true) }) {
            MainButton(stringResource(R.string.use_weight, "${plain(total)} $unit"), isTyped && !tooHeavy, {
                use(total, side)
                close {}
            })
        }
    }
}

// Out over the padding of what it's in, to its edges
fun Modifier.wide(by: Dp) = layout { box, limits ->
    val more = by.roundToPx()
    val inner = box.measure(limits.copy(minWidth = limits.minWidth + 2 * more, maxWidth = limits.maxWidth + 2 * more))
    layout(inner.width - 2 * more, inner.height) { inner.place(-more, 0) }
}

private val tip = Regex("\\s+(?=\\(?Tip:)")

// How to do an exercise from the library (Plus): the muscles it works, then the steps. A step's "Tip: …" goes on a
// quiet line of its own, so the step reads on its own mid-set
@Composable
fun HowToSteps(exercise: LibraryExercise) {
    val workouts = LocalMember.current.workouts
    var steps by remember { mutableStateOf<List<String>?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(exercise.id) {
        try {
            steps = workouts.steps(exercise.id)
        } catch (e: ApiError) {
            error = e
        }
    }
    val and = stringResource(R.string.and)
    fun list(names: List<String>) = if (names.size < 2) names.joinToString() else "${names.dropLast(1).joinToString()} $and ${names.last()}"
    val main = list(exercise.primaryMuscles.map(::named))
    val line = if (exercise.secondaryMuscles.isEmpty()) stringResource(R.string.works, main) else stringResource(R.string.works_also, main, list(exercise.secondaryMuscles.map(::named)))
    Text(buildAnnotatedString {
        append(line)
        val at = line.indexOf(main)
        addStyle(archivo(15, 700).toSpanStyle(), at, at + main.length)
    }, color = colours.ink, style = archivo(15))
    if (error != null) WrongText(error!!.text(), 14) else if (steps == null) Busy()
    steps?.forEachIndexed { i, step ->
        val parts = step.split(tip, 2)
        Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(12.dp)) {
            Text("${i + 1}", Modifier.widthIn(min = 18.dp).alignByBaseline(), colours.quiet, style = archivo(16, 700, 75f))
            Column(Modifier.weight(1f).alignByBaseline(), Arrangement.spacedBy(6.dp)) {
                Text(parts[0], color = colours.ink, style = archivo(16))
                parts.getOrNull(1)?.let { Text(it, color = colours.quiet, style = archivo(14)) }
            }
        }
    }
}

// The same in a pop-up of its own, from the menu of an exercise in the workout
@Composable
fun HowToSheet(exercise: LibraryExercise, onClose: () -> Unit) {
    if (LocalMember.current.plus) FormSheet(onClose, false, foot = { close -> MainButton(stringResource(R.string.done), true, { close {} }, outline = true) }) {
        SheetTitle(exercise.name)
        HowToSteps(exercise)
    } else FittedSheet(onClose) { close ->
        SheetTitle(exercise.name)
        PlusNote(stringResource(R.string.how_to_feature))
        MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
    }
}

// The two questions only the member can answer about a workout in progress on two devices (DraftSync.kt)
@Composable
fun DraftAsk(ask: DraftSync.Ask) {
    val member = LocalMember.current
    val sync = member.workouts.sync
    FittedSheet(sync::askLater) { close ->
        when (ask) {
            is DraftSync.Ask.Two -> {
                SheetTitle(stringResource(R.string.two_workouts), stringResource(R.string.two_workouts_about))
                Column(Modifier.group()) {
                    @Composable
                    fun row(draft: Draft, theirs: Boolean) = Row(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                        val name = draft.name.ifEmpty { stringResource(R.string.workout) }
                        val label = stringResource(R.string.carry_on_with, name)
                        Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                            Text(name, color = colours.ink, style = archivo(16, 600))
                            Text(
                                stringResource(if (theirs) R.string.done_elsewhere else R.string.done_here, draft.sets.count { it.done }, draft.sets.size),
                                color = colours.quiet, style = archivo(13),
                            )
                        }
                        PillButton(stringResource(R.string.go_on), {
                            sync.pick(theirs)
                            member.go(TabName.Workout)
                        }, Modifier.semantics { contentDescription = label })
                    }
                    row(ask.mine, theirs = false)
                    HorizontalDivider(color = colours.cardEdge)
                    row(ask.theirs, theirs = true)
                }
            }
            is DraftSync.Ask.Late -> {
                val name = ask.name.ifEmpty { stringResource(R.string.your_workout) }
                SheetTitle(
                    stringResource(if (ask.finished) R.string.already_finished else R.string.already_discarded, name),
                    pluralStringResource(if (ask.finished) R.plurals.late_finished else R.plurals.late_discarded, ask.sets, ask.sets),
                )
                SideBySide({
                    MainButton(stringResource(if (ask.sets == 1) R.string.leave_it_out else R.string.leave_them_out), true, { sync.settleLate(false) }, outline = true)
                }) { MainButton(stringResource(if (ask.sets == 1) R.string.keep_it else R.string.keep_them), true, { sync.settleLate(true) }) }
            }
        }
    }
}
