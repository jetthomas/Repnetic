package com.jetthomas.repnetic

import androidx.compose.foundation.layout.size
import androidx.compose.ui.semantics.error
import androidx.core.content.edit
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient

// The workout in progress and its working-out: the website's rules (gym-web/src: Draft.jsx, workout.js,
// progression.js, units.js, supersets.js, plates.js, setLimits.js), so both save the same thing

private const val KG_PER_LB = 0.45359237

@Suppress("EnumEntryName")
enum class WeightUnit {
    kg, lb;

    // The API's kg as the number to show: lb to 0.1, kg to 0.01
    fun fromKg(kg: Double): Double = if (this == lb) (kg / KG_PER_LB * 10).roundToLong() / 10.0 else (kg * 100).roundToLong() / 100.0

    // Kept to the gram, so lb survive the round trip
    fun toKg(weight: Double): Double = if (this == lb) (weight * KG_PER_LB * 1000).roundToLong() / 1000.0 else weight

    val plates: List<Double> get() = if (this == lb) listOf(45.0, 35.0, 25.0, 10.0, 5.0, 2.5) else listOf(25.0, 20.0, 15.0, 10.0, 5.0, 2.5, 1.25)
    val bars: List<Double> get() = if (this == lb) listOf(45.0, 35.0) else listOf(20.0, 15.0) // the usual one first
}

// 80.0 -> "80", 82.5 -> "82.5"
fun plain(number: Double): String = if (number % 1 == 0.0) number.toLong().toString() else number.toString()

@Serializable
enum class SetType(val letter: String, val title: Int) {
    @SerialName("warmup") Warmup("W", R.string.warmup_set),
    @SerialName("drop") Drop("D", R.string.drop_set),
    @SerialName("failure") Failure("F", R.string.failure_set),
}

// A set as typed: `weight` is in the workout's unit. `kg` is the exact weight it was filled in from. Kept as the
// website keeps one (Draft.jsx), like the rest of a draft, so either can go on with the other's
@Serializable
data class WorkSet(
    @Transient val id: String = newId(),
    val weight: String = "",
    val kg: Double? = null,
    val reps: String = "",
    val rir: String = "", // reps in reserve, 0 to 10
    val done: Boolean = false,
    val doneAt: Long? = null,
    val pr: Boolean = false,
    val side: String? = null, // "L" or "R" of a one-sided exercise
    val type: SetType? = null,
) {
    val isBlank get() = this == WorkSet(id = id)

    // A one-sided exercise's row as a left and a right one
    val pair get() = listOf("L", "R").map { copy(id = newId(), side = it) }

    // An 80 kg set shown as 176.4 lb goes back as 80, not 80.014
    fun exactKg(unit: WeightUnit): Double =
        if (kg != null && weight == plain(unit.fromKg(kg))) kg else unit.toKg(weight.toDoubleOrNull() ?: 0.0)

    // What the API takes; anything else can't be ticked
    fun isValid(unit: WeightUnit): Boolean {
        val weight = weight.toDoubleOrNull() ?: return false
        return weight in 0.0..unit.fromKg(1000.0) && (reps.toIntOrNull() ?: 0) in 1..1000
    }
}

// One of last time's sets, from the API. Empty beside a warm-up put in since
@Serializable
data class LastSet(val weightKg: Double? = null, val reps: Int? = null, val rir: Int? = null, val side: String? = null, val type: SetType? = null)

@Serializable
data class NextLift(val topKg: Double, val up: Boolean)

// GET /exercises/{id}/best. next: Plus only
@Serializable
data class Bests(
    val e1rmKg: Double? = null, val bodyweightReps: Int? = null, val next: NextLift? = null, val previous: List<LastSet> = emptyList(),
)

@Serializable
data class WorkExercise(
    @SerialName("added") val id: String = newId(), // this one's own: the same exercise can be in twice
    @SerialName("id") val exerciseId: Int,
    val name: String,
    val equipment: String? = null,
    val targetReps: Int? = null,
    val targetKg: Double? = null,
    val targetRir: Int? = null,
    val unilateral: Boolean = false, // a left and a right row for each set
    override val withNext: Boolean = false, // in a superset with the one after it
    val notes: String = "",
    // What Bests found
    val best: Double? = null,
    val bestReps: Int? = null,
    val next: NextLift? = null,
    val previous: List<LastSet> = emptyList(),
    val plates: List<Double>? = null, // each side's, put on by hand
    val from: Int? = null, // the exercise this one was swapped in for
    val sets: List<WorkSet> = listOf(WorkSet()),
) : Linkable<WorkExercise> {
    override val key get() = id
    override fun linked(on: Boolean) = copy(withNext = on)
    fun with(found: Bests) = copy(best = found.e1rmKg, bestReps = found.bodyweightReps, next = found.next, previous = found.previous)

    // The member's body weight is the load, and the weight box what's added to it
    val isBodyweight get() = equipment == "body only"
    val isStarted get() = sets.any { it.done }

    fun previous(j: Int): LastSet? = previous.getOrNull(j)

    // "W", "D" or "F" for a typed set, else its number among the normal ones; both sides of a pair share it
    fun label(j: Int): String {
        val number = sets.take(j + 1).count { it.type == null && it.side != "R" }
        return (sets[j].type?.letter ?: "$number") + sets[j].side.orEmpty()
    }

    // Plus: one step up from last time's heaviest set, or the same again
    fun suggestion(unit: WeightUnit): NextLift? {
        val next = next ?: return null
        if (equipment in setOf("body only", "bands", "exercise ball", "foam roll", "medicine ball")) return null
        val step = if (unit == WeightUnit.lb) unit.toKg(5.0) else if (equipment == "dumbbell" || equipment == "kettlebells") 2.0 else 2.5
        return if (next.up) NextLift(((next.topKg + step) * 1000).roundToLong() / 1000.0, true) else next
    }

    // What ticking set j would log: what was typed, else today's target, else last time's
    fun filled(j: Int, unit: WeightUnit, rir: Boolean = false): WorkSet {
        var set = sets[j]
        val last = previous(j)
        val goal = if (set.type == SetType.Warmup) null else suggestion(unit)?.topKg ?: targetKg
        val kg = goal ?: last?.weightKg ?: if (isBodyweight) 0.0 else null
        if (set.weight.isEmpty() && kg != null) set = set.copy(kg = kg, weight = plain(unit.fromKg(kg)))
        if (set.reps.isEmpty()) set = set.copy(reps = (last?.reps ?: targetReps)?.toString().orEmpty())
        if (rir && set.rir.isEmpty() && set.type != SetType.Warmup) set = set.copy(rir = targetRir?.toString().orEmpty())
        return set
    }

    fun withSet(j: Int, edit: (WorkSet) -> WorkSet) = copy(sets = sets.mapIndexed { i, set -> if (i == j) edit(set) else set })

    // One more row: a left and a right one for a one-sided exercise
    fun addSet() = copy(sets = sets + if (unilateral) WorkSet().pair else listOf(WorkSet()))

    // Last time's set goes with it, so the rows below keep their own
    fun removeSet(j: Int) = copy(sets = sets.filterIndexed { i, _ -> i != j }, previous = previous.filterIndexed { i, _ -> i != j })

    fun putBack(set: WorkSet, last: LastSet?, j: Int) =
        copy(sets = sets.putBack(j, set), previous = if (last == null) previous else previous.putBack(j, last))

    // As many rows as last time, unless the member has started on the `rows` empty ones. One swapped in keeps
    // the workout's number of sets, none of them warm-ups
    fun fillIn(found: Bests, rows: Int = 1): WorkExercise {
        val last = if (from == null) found.previous else found.previous.filter { it.type != SetType.Warmup }
        val filled = with(found.copy(previous = last))
        if (last.isEmpty() || sets.size != rows || !sets.all { it.isBlank }) return filled
        val sided = last.any { it.side != null }
        return filled.copy(
            unilateral = sided,
            sets = if (from == null) last.map { WorkSet(side = it.side, type = it.type) } else if (sided) sets.flatMap { it.pair } else sets,
        )
    }

    // A barbell's warm-ups before its first working set. None once that set or one before it is ticked
    fun warmups(unit: WeightUnit, bar: Double): List<Warmup> {
        val first = sets.indexOfFirst { it.type != SetType.Warmup }
        if (equipment != "barbell" || first < 0 || sets.take(first + 1).any { it.done }) return emptyList()
        return warmupsTo(filled(first, unit).weight.toDoubleOrNull() ?: return emptyList(), bar, unit)
    }

    // In place of any warm-up rows already there. Each gets an empty "previous", so the working sets keep their own
    fun addWarmups(found: List<Warmup>): WorkExercise {
        val old = sets.takeWhile { it.type == SetType.Warmup }.size
        val rows = found.flatMap { (weight, reps) ->
            val row = WorkSet(weight = plain(weight), reps = "$reps", type = SetType.Warmup)
            if (unilateral) row.pair else listOf(row)
        }
        return copy(sets = rows + sets.drop(old), previous = rows.map { LastSet(side = it.side) } + previous.drop(old))
    }

    // Each row becomes a left and a right one, or each pair one row again. Not once a set is ticked
    fun withSides(on: Boolean) = if (on) copy(
        unilateral = true, sets = sets.flatMap { it.pair }, previous = previous.flatMap { last -> listOf("L", "R").map { last.copy(side = it) } },
    ) else copy(
        unilateral = false, sets = sets.filter { it.side != "R" }.map { it.copy(side = null) },
        previous = previous.filter { it.side != "R" }.map { it.copy(side = null) },
    )

    // Another in this one's place: in its superset, and with as many sets. A warm-up isn't one, and a pair is one
    fun swappedFor(other: LibraryExercise) = WorkExercise(
        exerciseId = other.id, name = other.name, equipment = other.equipment, withNext = withNext, from = from ?: exerciseId,
        sets = List(max(1, sets.count { it.type != SetType.Warmup && it.side != "R" })) { WorkSet() },
    )
}

@Serializable
data class Rest(val from: Long, val ends: Long)

// The workout in progress, or one typed in afterwards
@Serializable
data class Draft(
    val clientId: String = newId(), // the server stores each once, however many times it's sent
    val name: String,
    val startedAt: Long = System.currentTimeMillis(),
    val unit: WeightUnit,
    val notes: String = "",
    val bodyKg: Double? = null,
    val rest: Rest? = null,
    val past: Boolean = false, // done earlier and typed in afterwards: a date and `minutes` instead of a running clock
    val minutes: String = "",
    @Transient val editingId: Int? = null, // a saved workout open for changes. Never kept on the phone
    val exercises: List<WorkExercise> = emptyList(),
) {
    val sets get() = exercises.flatMap { it.sets }
    val unticked get() = sets.count { !it.done && !(it.weight.isEmpty() && it.reps.isEmpty()) }

    fun withExercise(id: String, edit: (WorkExercise) -> WorkExercise) = copy(exercises = exercises.map { if (it.id == id) edit(it) else it })

    // Beats the best before this workout and the working sets ticked in it so far
    fun isPR(i: Int, j: Int): Boolean {
        val e = exercises[i]
        if (e.sets[j].type == SetType.Warmup) return false
        fun numbers(s: WorkSet) = Pair(s.exactKg(unit) + if (e.isBodyweight) bodyKg ?: 0.0 else 0.0, s.reps.toIntOrNull() ?: 0)
        fun oneRepMax(s: Pair<Double, Int>) = s.first * (1 + s.second / 30.0)
        val set = numbers(e.filled(j, unit))
        val others = e.sets.filterIndexed { k, s -> k != j && s.done && s.type != SetType.Warmup }.map(::numbers)
        if (set.first == 0.0) {
            val best = e.bestReps ?: return false
            return set.second > max(best, others.filter { it.first == 0.0 }.maxOfOrNull { it.second } ?: 0)
        }
        val best = e.best ?: 0.0
        return best > 0 && oneRepMax(set) > max(best, others.maxOfOrNull(::oneRepMax) ?: 0.0) // a first time is no PR
    }

    // The exercise to have open once set j of exercise i is ticked: round its superset, one set of each
    fun openAfter(i: Int, j: Int): Int {
        val sets = exercises[i].sets
        val next = sets.getOrNull(j + 1)
        if (next != null && !next.done && (sets[j].type == SetType.Warmup || next.side == "R" || next.type == SetType.Drop)) return i
        val ids = exercises.supersets
        return exercises.indices.map { (i + 1 + it) % exercises.size }
            .firstOrNull { k -> ids[k] == ids[i] && exercises[k].sets.any { !it.done } } ?: i
    }

    // When a past one was. Its name follows the date until it's changed, and so does the body weight, except a
    // saved workout's own. named: what one of a day is called
    fun happened(at: Long, now: Long = System.currentTimeMillis(), named: (Long) -> String): Draft {
        val to = at.coerceIn(0, now)
        return copy(startedAt = to, name = if (name == named(startedAt)) named(to) else name, bodyKg = if (editingId == null) null else bodyKg)
    }

    // One the server refused, to fix: as a live one its clock would run from days ago. A new id, as the old one
    // is over on their other devices
    fun asPast(): Draft {
        val last = sets.mapNotNull { it.doneAt }.maxOrNull()
        val took = if (past) minutes else last?.let { "${((it - startedAt) / 60_000.0).roundToInt()}" }.orEmpty()
        return copy(clientId = newId(), past = true, rest = null, minutes = took)
    }

    // Only ticked sets, and only exercises with one. unnamed: its name when the member cleared it
    fun toSend(unnamed: String): SentWorkout {
        val ids = exercises.supersets
        val kept = exercises.indices.filter { i -> exercises[i].sets.any { it.done } }
        val lastTick = sets.filter { it.done }.mapNotNull { it.doneAt }.maxOrNull() ?: startedAt
        val seconds = if (past) (minutes.toIntOrNull() ?: 0) * 60 else ((lastTick - startedAt) / 1000.0).roundToInt()
        return SentWorkout(
            clientId, newId(), name.trim().ifEmpty { unnamed }, Instant.ofEpochMilli(startedAt).toString(), notes.trim(),
            if (seconds > 0) min(86400, seconds) else null,
            kept.mapIndexed { k, i ->
                val e = exercises[i]
                SentExercise(
                    e.exerciseId, e.notes.trim(), k + 1 < kept.size && ids[kept[k + 1]] == ids[i],
                    e.sets.filter { it.done }.map {
                        SentSet(it.exactKg(unit), it.reps.toIntOrNull() ?: 0, it.rir.toIntOrNull(), it.side, it.type, if (e.isBodyweight) bodyKg else null)
                    },
                )
            },
        )
    }

    companion object {
        fun newPast(unit: WeightUnit, now: Long = System.currentTimeMillis(), named: (Long) -> String) =
            (now - 3_600_000).let { Draft(name = named(it), startedAt = it, unit = unit, past = true, minutes = "60") }

        // A saved workout opened for changes: every set ticked, and the weights saved back as they were unless edited
        fun editing(workout: WorkoutDetail, unit: WeightUnit) = Draft(
            name = workout.name, startedAt = Instant.parse(workout.date).toEpochMilli(), unit = unit, notes = workout.notes.orEmpty(),
            bodyKg = workout.exercises.flatMap { it.sets }.firstNotNullOfOrNull { it.bodyWeightKg }, past = true,
            minutes = workout.durationSec?.let { "${(it / 60.0).roundToInt()}" }.orEmpty(), editingId = workout.id,
            exercises = workout.exercises.map { e ->
                WorkExercise(
                    exerciseId = e.exerciseId, name = e.name, equipment = e.equipment, unilateral = e.sets.any { it.side != null },
                    withNext = e.supersetWithNext, notes = e.notes.orEmpty(),
                    sets = e.sets.map {
                        WorkSet(
                            weight = plain(unit.fromKg(it.weightKg)), kg = it.weightKg, reps = "${it.reps}", rir = it.rir?.toString().orEmpty(),
                            done = true, side = it.side, type = it.type,
                        )
                    },
                )
            },
        )
    }
}

fun <T> List<T>.putBack(at: Int, item: T) = min(at, size).let { take(it) + item + drop(it) }

// POST /workouts. saveId tells this save sent twice from the same workout finished on two devices, and is
// null on an import
@Serializable
data class SentWorkout(
    val clientId: String, val saveId: String? = null, val name: String, val date: String, val notes: String, val durationSec: Int?,
    val exercises: List<SentExercise>,
)

@Serializable
data class SentExercise(val exerciseId: Int, val notes: String, val supersetWithNext: Boolean, val sets: List<SentSet>)

@Serializable
data class SentSet(
    val weightKg: Double, val reps: Int, val rir: Int? = null, val side: String? = null, val type: SetType? = null, val bodyWeightKg: Double? = null,
)

fun newId(): String = UUID.randomUUID().toString()

// The fewest plates for each side of the bar, heaviest first
fun platesEachSide(weight: Double, bar: Double, have: List<Double>): List<Double> {
    // Counted in 1.25 steps, so the decimals add up. Capped, as a set can't be over 1000 kg
    val steps = floor((weight - bar) / 2 / 1.25 + 1e-9).coerceIn(0.0, 1000.0).toInt()
    val sizes = have.map { (it / 1.25).roundToInt() }
    val fewest = IntArray(steps + 1) { if (it == 0) 0 else Int.MAX_VALUE }
    val last = IntArray(steps + 1)
    for (n in 1..steps) for (s in sizes) {
        if (s <= n && fewest[n - s] != Int.MAX_VALUE && fewest[n - s] + 1 < fewest[n]) {
            fewest[n] = fewest[n - s] + 1
            last[n] = s
        }
    }
    var n = (steps downTo 0).first { fewest[it] != Int.MAX_VALUE }
    return buildList {
        while (n > 0) {
            add(last[n] * 1.25)
            n -= last[n]
        }
    }.sortedDescending()
}

fun loaded(side: List<Double>, bar: Double): Double = bar + 2 * side.sum()

data class Warmup(val weight: Double, val reps: Int)

// The empty bar, then 40, 60 and 80% of the working weight, each as near under it as the plates make. One no heavier
// than the last, or not lighter than the working set, is left out
fun warmupsTo(work: Double, bar: Double, unit: WeightUnit): List<Warmup> =
    listOf(0.0 to 10, 0.4 to 5, 0.6 to 3, 0.8 to 2).fold(emptyList()) { sets, (part, reps) ->
        val weight = loaded(platesEachSide(work * part, bar, unit.plates), bar)
        if (weight < work && weight > (sets.lastOrNull()?.weight ?: 0.0)) sets + Warmup(weight, reps) else sets
    }

// What a weight box may hold: digits and one decimal mark. Phones in many places type a comma
fun cleanWeight(text: String): String? = text.replace(',', '.').takeIf { it.isEmpty() || Regex("[0-9]+\\.?[0-9]*").matches(it) }

fun cleanReps(text: String): String? = text.takeIf { it.all { c -> c in '0'..'9' } }

// 754 s -> "12:34"
fun clock(seconds: Long): String = max(0, seconds).let { "${it / 60}:${"${it % 60}".padStart(2, '0')}" }

data class BirthDate(val day: String = "", val month: String = "", val year: String = "") {
    val date: LocalDate? = try {
        LocalDate.of(year.toInt(), month.toInt(), day.toInt())
    } catch (_: DateTimeException) {
        null
    } catch (_: NumberFormatException) {
        null
    }

    // What's wrong with the three boxes, or null. The API checks the age again
    fun error(today: LocalDate = LocalDate.now()): Int? {
        if (day.isEmpty() || month.isEmpty() || year.isEmpty()) return R.string.birth_date_missing
        if (year.length != 4 || date == null || date.year < 1900 || date > today) return R.string.birth_date_wrong
        return if (date.plusYears(16) > today) R.string.birth_date_young else null
    }

    companion object {
        // From YYYY-MM-DD
        fun of(date: String?): BirthDate = date.orEmpty().split('-').let { if (it.size == 3) BirthDate(it[2], it[1], it[0]) else BirthDate() }
    }
}
