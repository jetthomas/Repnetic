package com.jetthomas.repnetic

import androidx.annotation.StringRes
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// The Progress page's numbers and the weigh-ins: the website's rules (gym-web/src: insights.js, lifts.js, muscles.js,
// measurements.js and week.js), checked against it by StatsTest.kt

// A text of the app's by its id, filled in
typealias Say = (Int, Array<out Any>) -> String

private operator fun Say.invoke(@StringRes id: Int, vararg args: Any) = this(id, args)

// Food next to training

// GET /me/insights: 16 weeks, this one last. lifts null: not on Plus
@Serializable
data class Insights(val weeks: List<Week>, val lifts: List<Lift>? = null, val profile: Profile? = null) {
    @Serializable
    data class Week(val week: String, val foodDays: Int, val workouts: Int, val avgKcal: Double? = null, val avgProteinG: Double? = null, val sets: Double? = null) {
        val counts get() = foodDays >= FOOD_DAYS && workouts > 0
    }
    @Serializable
    data class Lift(val name: String, val est1rmKg: List<Double?>) // its best each week
    data class Row(val label: String, val weeks: Int, val value: Double, val text: String)
    data class Pattern(val title: String, val measure: String, val rows: List<Row>) // the weeks with more, then the rest

    // This week waits until it's over: half a week of sets would look like a bad week
    val good get() = weeks.dropLast(1).count { it.counts }

    // What this week has, and what it still needs before it counts
    fun thisWeek(say: Say): String {
        val w = weeks.lastOrNull() ?: return ""
        if (w.counts) return say(R.string.week_counts)
        if (w.foodDays == 0 && w.workouts == 0) return say(R.string.week_empty, FOOD_DAYS)
        val short = FOOD_DAYS - w.foodDays
        fun both(list: List<String>) = if (list.size > 1) say(R.string.this_and_that, list[0], list[1]) else list.first()
        val has = both(listOfNotNull(
            if (w.foodDays > 1) say(R.string.food_on_days, w.foodDays) else if (w.foodDays == 1) say(R.string.food_on_day) else null,
            if (w.workouts > 1) say(R.string.workouts_many, w.workouts) else if (w.workouts == 1) say(R.string.workouts_one) else null,
        ))
        val needs = both(listOfNotNull(
            if (short > 1) say(R.string.more_food_days, short) else if (short == 1) say(R.string.more_food_day) else null,
            if (w.workouts == 0) say(R.string.one_workout) else null,
        ))
        return say(R.string.week_needs, has, needs.capitalizedFirst)
    }

    // Up to three. It only says "in weeks you…", never that one caused the other, and only where eating or logging more
    // went with training better: it isn't here to tell anyone to eat less
    fun patterns(unit: WeightUnit, say: Say): List<Pattern> {
        val good = weeks.dropLast(1).withIndex().filter { it.value.counts }
        val found = mutableListOf<Pattern>()
        fun add(title: String, measure: String, labels: List<String>, sides: List<Side>, text: (Double) -> String) {
            found += Pattern(title, measure, labels.zip(sides) { label, side -> Row(label, side.weeks, side.value, text(side.value)) })
        }

        val protein = profile?.let { Targets.of(it) }?.proteinG ?: middle(good.map { it.value.avgProteinG ?: 0.0 }, 5)
        for (lift in lifts.orEmpty().take(3)) {
            // How much it moved since the last week that had it, a week
            val moved = good.mapNotNull { (i, w) ->
                val now = lift.est1rmKg.getOrNull(i) ?: return@mapNotNull null
                val before = lift.est1rmKg.take(i).indexOfLast { it != null }
                lift.est1rmKg.getOrNull(before)?.let { (w.avgProteinG ?: 0.0) to (now - it) / (i - before) }
            }
            val sides = compare(moved, { it.first >= protein }) { it.second } ?: continue
            // It has to have gone up, not only dropped more slowly, and by enough to be worth saying
            if (sides[0].value <= 0 || sides[0].value - sides[1].value < 0.25) continue
            add(say(R.string.pattern_lift, lift.name, protein), say(R.string.pattern_lift_measure), listOf(say(R.string.g_or_more, protein), say(R.string.under_g, protein)), sides) { kg ->
                val change = tenth(unit.fromKg(kg))
                "${if (change > 0) "+" else if (change < 0) "−" else ""}${"%.1f".format(Words.locale, abs(change))}\u00a0$unit"
            }
            break // the one they do most is enough
        }

        fun addSets(title: String, labels: List<String>, isMore: (Week) -> Boolean) {
            val sides = compare(good.map { it.value }, isMore) { it.sets ?: 0.0 }?.map { it.copy(value = it.value.roundToInt().toDouble()) } ?: return
            if (sides[0].value > sides[1].value * 1.05) add(title, say(R.string.pattern_sets_measure), labels, sides) { n ->
                if (n == 1.0) say(R.string.one_set) else say(R.string.many_sets, n.toInt())
            }
        }
        val kcal = middle(good.map { it.value.avgKcal ?: 0.0 }, 50)
        addSets(say(R.string.pattern_kcal, whole(kcal)), listOf(say(R.string.or_more, whole(kcal)), say(R.string.under, whole(kcal)))) { (it.avgKcal ?: 0.0) >= kcal }
        addSets(say(R.string.pattern_days, FOOD_DAYS + 1), listOf(say(R.string.days_or_more, FOOD_DAYS + 1), say(R.string.days_count, FOOD_DAYS))) { it.foodDays > FOOD_DAYS }
        return found
    }

    // Each lift's best in each of the last 12 weeks it was done. One done in a single week has no trend yet
    fun trends(unit: WeightUnit): List<LiftTrend> = lifts.orEmpty().map { lift ->
        LiftTrend(lift.name, lift.est1rmKg.takeLast(LiftTrend.WEEKS).mapIndexedNotNull { i, kg ->
            unit.fromKg(kg ?: 0.0).roundToInt().takeIf { it > 0 }?.let { LinePoint(i, it) }
        })
    }.filter { it.points.size > 1 }

    private data class Side(val weeks: Int, val value: Double)

    companion object {
        const val WEEKS = 6 // that count before there's a pattern to look for
        private const val FOOD_DAYS = 4 // a week counts with food on this many days and a workout
        private const val EACH_SIDE = 3 // of a comparison, or one odd week decides it

        // The middle value to the nearest `step`: a round number to read, and weeks much the same end up on one side of it
        private fun middle(numbers: List<Double>, step: Int): Int {
            val sorted = numbers.sorted()
            val n = sorted.size
            return if (n == 0) 0 else ((sorted[n / 2] + sorted[(n - 1) / 2]) / 2 / step).roundToInt() * step
        }

        // `value`'s average in the weeks `isMore` picks, then in the rest. null without enough of both
        private fun <T> compare(weeks: List<T>, isMore: (T) -> Boolean, value: (T) -> Double): List<Side>? =
            weeks.partition(isMore).toList().takeIf { sides -> sides.all { it.size >= EACH_SIDE } }?.map { Side(it.size, it.map(value).average()) }
    }
}

data class LinePoint(val i: Int, val value: Int)

data class LiftTrend(val name: String, val points: List<LinePoint>) {
    fun change(unit: WeightUnit, say: Say) = moved((points.last().value - points[0].value).toDouble(), unit.name, say)

    companion object {
        const val WEEKS = 12
    }
}

// "Up 1.5 cm", "Down 3 kg", "No change"
fun moved(by: Double, unit: String, say: Say): String =
    if (by == 0.0) say(R.string.no_change) else say(if (by > 0) R.string.up_by else R.string.down_by, plain(abs(by)), unit)

// To 0.1, half up as the website's Math.round does
fun tenth(n: Double): Double = floor(n * 10 + 0.5) / 10

val String.capitalizedFirst get() = replaceFirstChar { it.uppercase() }

// Records and the year

// GET /me/records: the best on each exercise. One of est1rmKg and reps, which is for sets with no weight added
@Serializable
data class Record(
    val exerciseId: Int, val name: String, val equipment: String? = null, val at: String, val est1rmKg: Double? = null, val reps: Int? = null,
    val beatEarlier: Boolean, val heaviest: Heaviest? = null,
) {
    @Serializable
    data class Heaviest(val weightKg: Double, val reps: Int, val at: String)

    fun isNew(now: Instant = Instant.now()) = beatEarlier && Duration.between(Instant.parse(at), now) < Duration.ofDays(7)
}

// GET /exercises/{id}/progress: the best in each of the last 50 workouts with it
@Serializable
data class Best(val at: String, val est1rmKg: Double, val reps: Int? = null)

// GET /me/year
@Serializable
data class YearReview(
    val workouts: List<String>, val records: List<String>, val durationSec: Int, val volumeKg: Double, val lifts: List<Lift>, val muscle: String? = null,
) {
    @Serializable
    data class Lift(val name: String, val est1rmKg: Double)

    companion object {
        const val ENOUGH = 5 // workouts in a year before there's a picture worth sharing
        const val CAR_KG = 1500
    }
}

// The most weeks in a row with one of these days in them
fun longestStreak(trained: Set<LocalDate>): Int {
    val mondays = trained.map { Week.days(it).first() }.toSet()
    return mondays.maxOfOrNull { monday -> if (monday.minusWeeks(1) in mondays) 0 else generateSequence(monday) { it.plusWeeks(1) }.takeWhile { it in mondays }.count() } ?: 0
}

// Muscles

object Muscle {
    val all = listOf(
        "abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms", "glutes", "hamstrings", "lats", "lower back", "middle back",
        "neck", "quadriceps", "shoulders", "traps", "triceps",
    )

    // Shown even at 0 sets, so a skipped one stands out. The small ones show only once trained
    private val major = listOf("chest", "lats", "middle back", "shoulders", "biceps", "triceps", "quadriceps", "hamstrings", "glutes", "calves", "abdominals")
    val target = 10.0..20.0 // hard sets a week most lifters grow best on

    // Sets in `days` as sets a week, to the nearest half, most first
    fun aWeek(rows: List<MuscleSets>, days: Int): List<MuscleSets> =
        (major.associateWith { 0.0 } + rows.associate { it.muscle to floor(it.sets * 14 / days + 0.5) / 2 })
            .map { (muscle, sets) -> MuscleSets(muscle, sets) }.sortedWith(compareBy({ -it.sets }, { it.muscle }))

    fun note(sets: Double, say: Say): String =
        if (sets < target.start) say(R.string.sets_to_go, plain(target.start - sets)) else say(if (sets > target.endInclusive) R.string.over_20 else R.string.on_target)
}

// Weight and body measurements

@Serializable
data class WeighIn(val date: String, val kg: Double)

// Always stored in cm. Members who weigh in lb see inches
@Serializable
data class Tape(val date: String, val part: Part, val cm: Double) {
    @Serializable
    enum class Part(@param:StringRes val title: Int) {
        @SerialName("waist") Waist(R.string.waist),
        @SerialName("chest") Chest(R.string.chest),
        @SerialName("hips") Hips(R.string.hips),
        @SerialName("arm") Arm(R.string.arm),
        @SerialName("thigh") Thigh(R.string.thigh),
    }

    @Suppress("EnumEntryName") // as they're shown
    enum class Unit {
        cm, `in`;

        fun fromCm(n: Double) = if (this == `in`) tenth(n / 2.54) else floor(n * 100 + 0.5) / 100
        fun toCm(n: Double) = if (this == `in`) floor(n * 254 + 0.5) / 100 else n

        // In inches the ends are rounded inwards, so a number in range is never just outside it once it's cm
        fun check(text: String): Check {
            val per = if (this == `in`) 2.54 else 1.0
            val range = ceil(10 / per * 10) / 10..floor(300 / per * 10) / 10
            return checkNumber(text, range, R.string.measurement_wrong, plain(range.start), plain(range.endInclusive), name)
        }

        companion object {
            fun of(weight: WeightUnit) = if (weight == WeightUnit.lb) `in` else cm
        }
    }

    fun change(from: Tape, unit: Unit, say: Say) = moved(tenth(unit.fromCm(cm) - unit.fromCm(from.cm)), unit.name, say)

    companion object {
        // Each part measured, its first and its latest. `list` is oldest first
        fun byPart(list: List<Tape>): List<Pair<Tape, Tape>> =
            Part.entries.mapNotNull { part -> list.filter { it.part == part }.takeIf { it.isNotEmpty() }?.let { it.first() to it.last() } }
    }
}

// What was last loaded, so a page opened again shows it while it asks once more
class Stats(private val call: suspend (String, String, String?, Int) -> String) {
    var insights by mutableStateOf<Insights?>(null)
        private set
    var records by mutableStateOf<List<Record>?>(null)
        private set
    var muscles by mutableStateOf(emptyMap<Int, List<MuscleSets>>()) // by how many days
        private set
    var progress by mutableStateOf(emptyMap<Int, List<Best>>()) // by exercise
        private set
    var years by mutableStateOf(emptyMap<Int, YearReview>())
        private set
    var weights by mutableStateOf<List<WeighIn>?>(null) // the last 90, oldest first
        private set
    var goal by mutableStateOf<Goal?>(null) // null: not known yet
        private set
    var tapes by mutableStateOf<List<Tape>?>(null)
        private set

    @Serializable
    data class Goal(val kg: Double? = null)

    private suspend inline fun <reified T> get(path: String): T = readAnswer(call("GET", path, null, 20_000))

    // The member deleted it all
    fun forgetHealthData() {
        insights = null
        weights = null
        goal = null
        tapes = null
    }

    suspend fun loadInsights() {
        insights = get<Insights>("/me/insights?offset=${OffsetDateTime.now().offset.totalSeconds / 60}")
    }
    suspend fun loadRecords() {
        records = get<List<Record>>("/me/records")
    }
    suspend fun loadMuscles(days: Int) {
        val rows = get<List<MuscleSets>>("/me/muscles?days=$days")
        muscles = muscles + (days to rows)
    }
    suspend fun loadProgress(exerciseId: Int) {
        val list = get<List<Best>>("/exercises/$exerciseId/progress")
        progress = progress + (exerciseId to list)
    }

    // From its first midnight here to its last
    suspend fun loadYear(year: Int) {
        fun start(year: Int) = LocalDate.of(year, 1, 1).atStartOfDay(ZoneId.systemDefault()).toInstant()
        val review = get<YearReview>("/me/year?from=${start(year)}&to=${start(year + 1)}")
        years = years + (year to review)
    }

    suspend fun loadWeights() {
        weights = get<List<WeighIn>>("/me/weights")
    }
    suspend fun loadGoal() {
        goal = get<Goal>("/me/goal-weight")
    }
    suspend fun saveGoal(kg: Double?) {
        val _ = call("PUT", "/me/goal-weight", JsonObject(mapOf("kg" to JsonPrimitive(kg))).toString(), 20_000) // null, not left out, takes it off
        goal = Goal(kg)
    }

    // Today's: a second on the same day takes the first one's place. Shown at once; back as it was if it can't be saved
    suspend fun weighIn(kg: Double) {
        val new = WeighIn("${LocalDate.now()}", kg)
        val before = weights
        weights = before.orEmpty().filter { it.date != new.date } + new
        save("PUT", "/me/weights", json.encodeToString(new)) { weights = before }
    }
    suspend fun remove(gone: WeighIn) {
        val before = weights
        weights = before?.minus(gone)
        save("DELETE", "/me/weights/${gone.date}", null) { weights = before }
    }

    suspend fun loadTapes() {
        tapes = get<List<Tape>>("/me/measurements")
    }
    suspend fun measure(part: Tape.Part, cm: Double) {
        val new = Tape("${LocalDate.now()}", part, cm)
        val before = tapes
        tapes = before.orEmpty().filter { it.date != new.date || it.part != part } + new
        save("PUT", "/me/measurements", json.encodeToString(new)) { tapes = before }
    }
    suspend fun remove(gone: Tape) {
        val before = tapes
        tapes = before?.minus(gone)
        save("DELETE", "/me/measurements/${gone.date}/${gone.part.name.lowercase()}", null) { tapes = before }
    }

    private suspend fun save(method: String, path: String, body: String?, undo: () -> Unit) {
        try {
            val _ = call(method, path, body, 20_000)
        } catch (e: ApiError) {
            undo()
            throw e
        }
    }
}
