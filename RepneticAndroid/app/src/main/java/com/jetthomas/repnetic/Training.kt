package com.jetthomas.repnetic

import android.content.Context
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.key
import androidx.compose.ui.semantics.error
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlinx.serialization.Serializable

// What the website and the apps share (gym-web/src/appTraining.test.jsx writes training.json from it): the ready-made
// plans, what can stand in for an exercise, the one-sided ones and the body map
@Serializable
class Training(
    val goals: List<Goal>, val days: List<Days>, val equipment: List<Choice>, private val plans: List<Plan>,
    private val standIns: Map<String, List<String>>, private val oneSided: Set<String>,
    val figure: List<List<Double>>, val front: Map<String, List<List<Double>>>, val back: Map<String, List<List<Double>>>, // outlines, each x, y, x, y
) {
    @Serializable
    class Goal(val id: String, val name: String, val main: List<Int>, val other: List<Int>) // [sets, reps] for the big lifts, and the rest

    @Serializable
    class Choice(val id: String, val name: String)

    @Serializable
    class Days(val id: String, val name: String, val splits: List<Choice>)

    @Serializable
    class Plan(val split: String, val equipment: String, val routines: List<Routine>) {
        @Serializable
        class Routine(val name: String, val exercises: List<List<String>>) // each exercise, then its substitutes
    }

    // A member's own exercise isn't in the list: its name says it
    fun isOneSided(name: String) = name in oneSided || oneSidedWords.containsMatchIn(name)

    // What to do in an exercise's place: the one it was itself swapped in for, so there's always a way back, then its substitutes
    fun standIns(exercise: WorkExercise, library: List<LibraryExercise>): List<LibraryExercise> =
        (listOf(library.find { it.id == exercise.from }) + standIns[exercise.name].orEmpty().map { name -> library.find { it.name == name && !it.mine } })
            .filterNotNull().distinctBy { it.id }.filter { it.id != exercise.exerciseId }

    // A ready-made plan's routines, for exercises this library has
    fun plan(goal: String, split: String, equipment: String, library: List<LibraryExercise>): List<PlannedRoutine> {
        val numbers = goals.find { it.id == goal } ?: return emptyList()
        val plan = plans.find { it.split == split && it.equipment == equipment } ?: return emptyList()
        val byName = library.filter { !it.mine }.associateBy { it.name }
        return plan.routines.map { routine ->
            PlannedRoutine(named(routine.name), routine.exercises.mapIndexedNotNull { i, names ->
                val options = names.mapNotNull(byName::get)
                val (sets, reps) = if (i < 2) numbers.main else numbers.other
                options.firstOrNull()?.let { RoutineRow(it.id, it.name, "$sets", "$reps", options = options) }
            })
        }.filter { it.rows.isNotEmpty() }
    }

    companion object {
        private val oneSidedWords =
            Regex("one[- ]?(arm|leg|hand)|single[- ]?(arm|leg|hand)|unilateral|lunge|split squat|step[- ]?up|pistol|bulgarian", RegexOption.IGNORE_CASE)
        private var shared: Training? = null

        fun of(context: Context): Training = shared ?: context.resources.openRawResource(R.raw.training)
            .use { json.decodeFromString<Training>(it.readBytes().decodeToString()) }.also { shared = it }
    }
}

// clientId: the server makes it once, however many times it's sent
data class PlannedRoutine(val name: String, val rows: List<RoutineRow>, val clientId: String = newId())

// An exercise of a routine as typed. Blank sets are 1, and the other blanks no target. kg: the exact weight it was
// filled in from. options: what it can be swapped for in a ready-made plan
data class RoutineRow(
    val exerciseId: Int, val name: String, val sets: String = "3", val reps: String = "", val weight: String = "", val kg: Double? = null,
    val rir: String = "", override val withNext: Boolean = false, val options: List<LibraryExercise> = emptyList(), override val key: String = newId(),
) : Linkable<RoutineRow> {
    override fun linked(on: Boolean) = copy(withNext = on)

    val setsCheck get() = checkNumber(sets, 1.0..20.0, R.string.sets_wrong)
    val repsCheck get() = checkNumber(reps, 1.0..1000.0, R.string.reps_wrong)
    val rirCheck get() = checkNumber(rir, 0.0..10.0, R.string.rir_wrong)
    fun weightCheck(unit: WeightUnit) = unit.fromKg(1000.0).let { checkNumber(weight, 0.0..it, R.string.weight_wrong, plain(it), unit.name) }
    fun isValid(unit: WeightUnit) = listOf(setsCheck, repsCheck, weightCheck(unit), rirCheck).all { it.error == null }

    companion object {
        fun rows(routine: Routine, unit: WeightUnit) = routine.exercises.map { e ->
            RoutineRow(
                e.exerciseId, e.name, "${e.sets}", e.reps?.toString().orEmpty(), e.weightKg?.let { plain(unit.fromKg(it)) }.orEmpty(), e.weightKg,
                e.rir?.toString().orEmpty(), e.supersetWithNext,
            )
        }
    }
}

fun newRoutine(name: String, rows: List<RoutineRow>, unit: WeightUnit, clientId: String? = null) = NewRoutine(name.trim(), rows.mapIndexed { i, row ->
    NewRoutine.Item(
        row.exerciseId, row.sets.toIntOrNull() ?: 1, row.reps.toIntOrNull(),
        if (row.weight.isEmpty()) null else WorkSet(weight = row.weight, kg = row.kg).exactKg(unit), row.rir.toIntOrNull(), row.withNext && i + 1 < rows.size,
    )
}, clientId)

// A list with supersets in it: a workout's exercises, or a routine's

interface Linkable<T> {
    val key: String
    val withNext: Boolean
    fun linked(on: Boolean): T
}

// The number of each one's superset; linked ones share it
val List<Linkable<*>>.supersets: List<Int>
    get() = indices.fold(emptyList()) { ids, i -> ids + if (i > 0 && this[i - 1].withNext) ids[i - 1] else i }

// The places in the list of each superset, or of one on its own
val List<Linkable<*>>.groups: List<IntRange>
    get() = supersets.let { ids -> ids.distinct().map { it..ids.lastIndexOf(it) } }

// The one before it stays linked only if this one was linked on too
fun <T : Linkable<T>> List<T>.takeOut(i: Int): List<T> =
    mapIndexed { k, e -> if (k == i - 1) e.linked(e.withNext && this[i].withNext) else e }.filterIndexed { k, _ -> k != i }

// One place up (-1) or down (1). Inside a superset it swaps with its neighbour; at its edge the whole
// superset moves past the next one, so moving never splits one up
fun <T : Linkable<T>> List<T>.moved(i: Int, by: Int): List<T> {
    val ids = supersets
    val to = i + by
    if (to !in indices) return this
    if (ids[i] == ids[to]) return mapIndexed { k, e ->
        when (k) {
            i -> this[to].linked(e.withNext)
            to -> this[i].linked(e.withNext)
            else -> e
        }
    }
    val all = groups
    val at = all.indexOfFirst { i in it }
    return landed(this[i].key, at + by)
}

// Dragged: the superset one is in goes before the `at`th of the others
fun <T : Linkable<T>> List<T>.landed(key: String, at: Int): List<T> {
    val i = indexOfFirst { it.key == key }
    val mine = groups.find { i in it } ?: return this
    return (groups - setOf(mine)).putBack(at, mine).flatMap(::slice)
}

// Where what's held lands, `y` rows down the list of the others (how many rows each takes): the nearest gap, and
// the rows above it
data class Landing(val at: Int, val above: Int)

fun landing(y: Double, others: List<Int>): Landing =
    others.runningFold(0, Int::plus).withIndex().minBy { abs(it.value - y) }.let { Landing(it.index, it.value) }

// What to suggest for a routine being made (gym-web/src/routineSuggestions.js, with its reasons)
object Suggestions {
    private class Part(val why: String, val muscles: List<String>, name: String = "", not: String = "", val classics: List<String>) {
        private val name = Regex(name, RegexOption.IGNORE_CASE)
        private val not = not.ifEmpty { null }?.let { Regex(it, RegexOption.IGNORE_CASE) }

        fun fits(e: LibraryExercise) =
            muscles.any { it in e.primaryMuscles } && name.containsMatchIn(e.name) && not?.containsMatchIn(e.name) != true
    }

    private class Day(val name: String, val muscles: List<String>, val parts: List<Part>)

    data class Suggestion(val exercise: LibraryExercise, val why: String)

    private val days = listOf(
        Day("push", listOf("chest", "shoulders", "triceps"), listOf(
            Part("Chest press", listOf("chest"), "press|push-?up", "incline|decline", listOf("Barbell Bench Press - Medium Grip", "Dumbbell Bench Press")),
            Part("Upper chest", listOf("chest"), "incline", classics = listOf("Barbell Incline Bench Press - Medium Grip", "Incline Dumbbell Press")),
            Part("Shoulder press", listOf("shoulders"), "press", classics = listOf("Dumbbell Shoulder Press", "Standing Military Press")),
            Part("Triceps", listOf("triceps"), classics = listOf("Triceps Pushdown", "Dips - Triceps Version")),
            Part("Side delts", listOf("shoulders"), "lateral raise", classics = listOf("Side Lateral Raise")),
        )),
        Day("pull", listOf("lats", "middle back", "biceps", "traps"), listOf(
            Part("Vertical pull", listOf("lats"), "pull-?up|chin-?up|pulldown", classics = listOf("Pullups", "Wide-Grip Lat Pulldown")),
            Part("Row", listOf("lats", "middle back"), "row", classics = listOf("Bent Over Barbell Row", "Seated Cable Rows")),
            Part("Biceps", listOf("biceps"), classics = listOf("Barbell Curl", "Hammer Curls")),
            Part("Rear delts", listOf("shoulders"), "face pull|rear|reverse fly", classics = listOf("Face Pull", "Reverse Flyes")),
        )),
        Day("leg", listOf("quadriceps", "hamstrings", "glutes", "calves", "adductors", "abductors"), listOf(
            Part("Squat", listOf("quadriceps"), "squat|leg press", classics = listOf("Barbell Squat", "Leg Press")),
            Part("Hip hinge", listOf("hamstrings", "glutes", "lower back"), "deadlift|good morning|hip thrust", classics = listOf("Romanian Deadlift", "Barbell Hip Thrust")),
            Part("Hamstring curl", listOf("hamstrings"), "curl", classics = listOf("Lying Leg Curls")),
            Part("Single leg", listOf("quadriceps", "glutes"), "lunge|split squat|step-?up", classics = listOf("Dumbbell Lunges")),
            Part("Calves", listOf("calves"), classics = listOf("Standing Calf Raises", "Seated Calf Raise")),
        )),
    )

    // The combined days' parts, in the order to fill them: the big lifts first
    private val combined = mapOf(
        "upper" to listOf("Chest press", "Row", "Shoulder press", "Vertical pull", "Triceps", "Biceps", "Upper chest", "Side delts", "Rear delts"),
        "full body" to listOf("Squat", "Chest press", "Row", "Hip hinge", "Shoulder press", "Vertical pull", "Single leg", "Biceps", "Triceps", "Calves"),
    )

    private val named = listOf(
        "full body" to "full.?body", "upper" to "\\bupper\\b", "lower" to "\\blower\\b", "push" to "\\bpush\\b", "pull" to "\\bpull\\b", "leg" to "\\blegs?\\b",
    ).map { (day, words) -> day to Regex(words, RegexOption.IGNORE_CASE) }

    private fun parts(day: String): List<Part> = combined[day]?.map { why -> days.flatMap { it.parts }.first { it.why == why } }
        ?: days.first { it.name == if (day == "lower") "leg" else day }.parts

    // The kind of day the name says, else the one its exercises make
    private fun day(name: String, inRoutine: List<LibraryExercise>): String? {
        named.find { it.second.containsMatchIn(name) }?.let { return it.first }
        val kinds = inRoutine.mapNotNull { e ->
            (days.find { day -> day.parts.any { it.fits(e) } } ?: days.find { day -> day.muscles.any { it in e.primaryMuscles } })?.name
        }
        fun balanced(a: Int, b: Int) = a > 0 && b > 0 && max(a, b) <= 2 * min(a, b)
        val (push, pull, leg) = days.map { day -> kinds.count { it == day.name } }
        return when {
            balanced(leg, push + pull) -> "full body"
            leg > push + pull -> "leg"
            balanced(push, pull) -> "upper"
            push > pull -> "push"
            pull > 0 -> "pull"
            else -> null
        }
    }

    // The kind of day it is, and up to four exercises for what it's missing
    fun find(ids: List<Int>, library: List<LibraryExercise>, name: String): Pair<String?, List<Suggestion>> {
        val inRoutine = ids.mapNotNull { id -> library.find { it.id == id } }
        val day = day(name, inRoutine) ?: return null to emptyList()
        val taken = ids.toMutableSet()
        val found = mutableListOf<Suggestion>()
        for (part in parts(day)) {
            if (found.size == 4) break
            if (inRoutine.any(part::fits)) continue
            val pick = part.classics.firstNotNullOfOrNull { name -> library.findLast { it.name == name && it.id !in taken } }
                ?: library.filter { part.fits(it) && it.id !in taken }.minWithOrNull(compareBy({ it.name.length }, { it.name })) ?: continue
            taken += pick.id
            found += Suggestion(pick, named(part.why))
        }
        return day to found
    }
}

// The dashboard's numbers

fun dayOf(date: String): LocalDate = dayOf(Instant.parse(date).toEpochMilli())
fun dayOf(ms: Long): LocalDate = Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault()).toLocalDate()

object Week {
    // Monday to Sunday of the week a day falls in
    fun days(day: LocalDate = LocalDate.now()): List<LocalDate> =
        day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).let { monday -> List(7) { monday.plusDays(it.toLong()) } }

    // Weeks in a row with a workout. This week only breaks the run once it's over
    fun streak(trained: Set<LocalDate>, today: LocalDate = LocalDate.now()): Int {
        val weeks = generateSequence(days(today).first()) { it.minusWeeks(1) }.map { monday -> days(monday).any { it in trained } }
        return weeks.drop(if (weeks.first()) 0 else 1).takeWhile { it }.count()
    }

    // A month in rows of 7, Monday first, with null in the gaps
    fun month(month: YearMonth): List<LocalDate?> {
        val all = List(month.atDay(1).dayOfWeek.value - 1) { null } + List(month.lengthOfMonth()) { month.atDay(it + 1) }
        return all + List((7 - all.size % 7) % 7) { null }
    }

    data class Totals(val workouts: Int, val sets: Int, val seconds: Int)

    // The last 7 days, today included
    fun totals(workouts: List<PastWorkout>, today: LocalDate = LocalDate.now()): Totals =
        workouts.filter { dayOf(it.date) in today.minusDays(6)..today }.let { recent -> Totals(recent.size, recent.sumOf { it.sets }, recent.sumOf { it.durationSec ?: 0 }) }

    // How strongly the body map fills a muscle in: 10 sets a week or more is the reddest
    fun shade(sets: Double): Float = if (sets >= 10) 1f else if (sets >= 5) 0.7f else if (sets > 0) 0.4f else 0f
}

// The routine to do next: the first never done, else the one done longest ago. A workout counts for a routine when it has its name
fun nextRoutine(routines: List<Routine>, workouts: List<PastWorkout>): Pair<Routine, PastWorkout?>? {
    fun key(name: String) = name.trim().lowercase()
    val all = routines.filter { it.exercises.isNotEmpty() }.map { r -> r to workouts.find { key(it.name) == key(r.name) } }
    return all.find { it.second == null } ?: all.minByOrNull { Instant.parse(it.second!!.date) }
}
