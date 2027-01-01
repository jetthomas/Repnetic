package com.jetthomas.repnetic

import androidx.annotation.StringRes
import java.security.MessageDigest
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.floor
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.serialization.Serializable

// A CSV file read in, and everything logged written out as one: the website's rules (gym-web/src: importCsv.js,
// exportCsv.js and csvNames.js), checked against it by ImportTest.kt

// A food as GET /me/export sends it, with the day and meal it was eaten at
@Serializable
data class DatedFood(val date: String, val meal: Meal, val name: String, val kcal: Double, val proteinG: Double, val carbsG: Double, val fatG: Double) {
    val food get() = Food(name, kcal, proteinG, carbsG, fatG)
}

@Serializable
data class DayWater(val date: String, val ml: Int)

// Everything logged, oldest first. GET /me/export sends it in pages, the newest first. pages: on the first one
@Serializable
data class WholeLog(
    val more: Boolean = false, val pages: Int? = null, val workouts: List<WorkoutDetail>, val food: List<DatedFood>, val bodyWeights: List<WeighIn>,
    val water: List<DayWater>, val measurements: List<Tape>,
) {
    fun after(older: WholeLog) = WholeLog(
        older.more, pages, older.workouts + workouts, older.food + food, older.bodyWeights + bodyWeights, older.water + water, older.measurements + measurements,
    )
}

// What an export's cells call each set type, meal and body part: English in any language, as its headings are
private val csvNames = mapOf(
    "warmup" to "Warm-up", "drop" to "Drop set", "failure" to "To failure", "breakfast" to "Breakfast", "lunch" to "Lunch", "dinner" to "Dinner",
    "snacks" to "Snacks", "waist" to "Waist", "chest" to "Chest", "hips" to "Hips", "arm" to "Arm", "thigh" to "Thigh",
)
private val String.fromCsvName get() = csvNames.entries.find { it.value == this }?.key ?: this
private val Enum<*>.csvName get() = csvNames.getValue(name.lowercase())
private inline fun <reified T : Enum<T>> named(cell: String): T? = cell.fromCsvName.let { key -> enumValues<T>().find { it.name.lowercase() == key } }

// "82,5" or "82.5"
private val String.number get() = trim().replaceFirst(',', '.').takeIf { it.isNotEmpty() && (it.last().isDigit() || it.last() == '.') }?.toDoubleOrNull()?.takeIf { it.isFinite() }

// As it was typed: the export puts a ' before text a spreadsheet would run as a formula
private val String.typed get() = (if (length > 1 && this[0] == '\'' && this[1] in "=+-@\t\r") drop(1) else this).trim()

// Without the hidden and control characters the API refuses. Notes keep their line breaks
private fun String.clean(keepLines: Boolean) = map { c ->
    val hidden = c.isISOControl() || c in '\u202A'..'\u202E' || c in '\u2066'..'\u2069'
    if (hidden && !(keepLines && (c == '\n' || c == '\t'))) ' ' else c
}.joinToString("").trim()

// What's wrong with a file, in the app's own words
class CsvError(@param:StringRes val text: Int, vararg val args: Any) : Exception()

// Reading

// unit null: the file doesn't say. skipped: sets with no reps, timed or cardio. log: Repnetic's own export's other sections
class CsvFile(val workouts: List<Workout>, val unit: WeightUnit?, val skipped: Int, val log: Log?) {
    @Serializable
    data class Row(val weight: Double, val reps: Int = 0, val type: SetType? = null, val rir: Int? = null, val side: String? = null, val bodyWeightKg: Double? = null)
    @Serializable
    data class Exercise(val name: String, val superset: String, val notes: String = "", val sets: List<Row>)

    // key: tells one from another in the file. start: in ms
    data class Workout(val key: String = "", val name: String, val start: Long, val durationSec: Double?, val notes: String, val exercises: List<Exercise>)
    @Serializable
    data class Log(val food: List<DatedFood>, val bodyWeights: List<WeighIn>, val water: List<DayWater>, val measurements: List<Tape>)

    // Each name in the file and how many sets it has
    val names: Map<String, Int> = workouts.flatMap { it.exercises }.groupingBy { it.name }.fold(0) { n, e -> n + e.sets.size }

    // Repnetic's own export may be of this very account: the workouts that aren't in it yet
    fun newWorkouts(there: WholeLog): List<Workout> {
        // One from before exports had a Start time has none in its key
        val have = there.workouts.flatMap { w -> listOf("", clockOf(w.date)).map { ownKey("${dayOf(w.date)}", it, w.name) } }.toSet()
        return workouts.filter { it.key !in have }
    }

    // One row of the file, read by whichever layout it has. isFirst: two of the same exercise in a row stay two
    private class Read(
        val key: String, val name: String, val start: Long?, val durationSec: Double?, val notes: String, val exercise: String, val superset: String = "",
        val isFirst: Boolean = false, val exerciseNotes: String = "", val reps: Double?, val set: Row,
    )

    companion object {
        const val EXAMPLE = "Date,Workout Name,Exercise Name,Set Order,Weight,Reps\n" +
            "2026-05-11 18:30,Push day,Bench Press,W,40,10\n2026-05-11 18:30,Push day,Bench Press,1,80,8\n" +
            "2026-05-11 18:30,Push day,Bench Press,2,80,7\n2026-05-11 18:30,Push day,Push-up,1,,15"

        // Three layouts: Title Case (Date, Exercise Name, Reps…), snake_case (start_time, exercise_title, reps…), and
        // Repnetic's own, in sections
        fun read(text: String): CsvFile {
            val all = cells(text)
            val sections = all.firstOrNull()?.let(::title)?.let { sections(all) }
            val table = if (sections == null) all else sections["Workouts"].orEmpty()
            val header = Header(table.firstOrNull().orEmpty())
            val (unit, read) = when {
                sections != null -> WeightUnit.kg to ::own
                "date" in header && "exercise name" in header && "reps" in header -> null to ::titleCase
                "start_time" in header && "exercise_title" in header && "reps" in header ->
                    (if ("weight_lbs" in header) WeightUnit.lb else if ("weight_kg" in header) WeightUnit.kg else null) to ::snakeCase
                else -> throw CsvError(R.string.csv_unreadable)
            }
            var skipped = 0
            val found = linkedMapOf<String, Workout>()
            table.drop(1).forEachIndexed { i, cells ->
                val r = read { header.of(cells, it) }
                val exercise = r.exercise.trim()
                if (r.reps == null || r.reps !in 1.0..1000.0 || r.reps % 1 != 0.0 || exercise.isEmpty()) {
                    skipped++
                    return@forEachIndexed
                }
                // The header is row 1. The export's title is a row above it
                val start = r.start ?: throw CsvError(R.string.csv_bad_date, i + if (sections == null) 2 else 3)
                val w = found[r.key] ?: Workout(r.key, r.name.trim(), start, r.durationSec, "", emptyList())
                // A set of another exercise, or superset, than the row before starts a new one
                val last = w.exercises.lastOrNull()?.takeIf { it.name == exercise && it.superset == r.superset && !r.isFirst }
                val now = (last ?: Exercise(exercise, r.superset, r.exerciseNotes, emptyList())).let { it.copy(sets = it.sets + r.set.copy(reps = r.reps.toInt())) }
                found[r.key] = w.copy(notes = w.notes.ifEmpty { r.notes.trim() }, exercises = (if (last == null) w.exercises else w.exercises.dropLast(1)) + now)
            }
            return CsvFile(found.values.sortedBy { it.start }, unit, skipped, sections?.let(::readLog))
        }

        // The cells, row by row. Quoted ones may hold the delimiter, "" and line breaks. It's a comma, or a semicolon when
        // the header row has more of those
        fun cells(text: String): List<List<String>> {
            val src = text.removePrefix("\uFEFF")
            val header = src.substringBefore('\n')
            val delimiter = if (header.count { it == ';' } > header.count { it == ',' }) ';' else ','
            val rows = mutableListOf<List<String>>()
            var row = mutableListOf<String>()
            val cell = StringBuilder()
            var quoted = false
            fun endCell() {
                row += cell.toString()
                cell.clear()
            }
            fun endRow() {
                endCell()
                rows += row
                row = mutableListOf()
            }
            var i = 0
            while (i < src.length) {
                val c = src[i]
                when {
                    quoted && c != '"' -> cell.append(c)
                    quoted && src.getOrNull(i + 1) == '"' -> {
                        cell.append('"')
                        i++
                    }
                    c == '"' -> quoted = !quoted
                    c == delimiter -> endCell()
                    c == '\n' || c == '\r' -> {
                        if (c == '\r' && src.getOrNull(i + 1) == '\n') i++
                        endRow()
                    }
                    else -> cell.append(c)
                }
                i++
            }
            if (cell.isNotEmpty() || row.isNotEmpty()) endRow()
            return rows.filter { cells -> cells.any { it.isNotBlank() } }
        }

        // A cell by its heading, in small letters: "" for one the file doesn't have
        private class Header(row: List<String>) {
            private val columns = row.map { it.trim().lowercase() }
            operator fun contains(name: String) = name in columns
            fun of(cells: List<String>, name: String) = cells.getOrNull(columns.indexOf(name)).orEmpty()
        }

        // The export's sections start with a row that has nothing but their title
        private fun title(row: List<String>): String? =
            row[0].trim().takeIf { it in setOf("Workouts", "Calories", "Body weight", "Water", "Measurements") && row.drop(1).all(String::isBlank) }

        private fun sections(rows: List<List<String>>): Map<String, List<List<String>>> {
            val sections = mutableMapOf<String, MutableList<List<String>>>()
            var now = mutableListOf<List<String>>()
            for (row in rows) {
                val title = title(row)
                if (title == null) now += row else {
                    now = mutableListOf()
                    sections[title] = now
                }
            }
            return sections
        }

        private val isoDate = Regex("^(\\d{4})-(\\d{1,2})-(\\d{1,2})(?:[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?")
        private val wordDate = Regex("^(\\d{1,2}) ([A-Za-z]{3})[A-Za-z]* (\\d{4}),? (\\d{1,2}):(\\d{2})")
        private val zoneEnd = Regex("([zZ])$|([+-])(\\d{2}):?(\\d{2})$")
        private val months = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")

        // In ms, in the phone's own time zone: "2026-05-11 18:30", "2026-05-11T18:30:00" or "11 May 2026, 18:30". One with a
        // zone ("…Z", "+02:00") keeps it
        fun date(text: String): Long? = try {
            val s = text.trim()
            isoDate.find(s)?.let { m ->
                val n = m.groupValues.drop(1).map { it.toIntOrNull() }
                val zone = zoneEnd.find(s)?.takeIf { n[3] != null }?.groupValues?.let { z ->
                    if (z[1].isNotEmpty()) ZoneOffset.UTC else ZoneOffset.ofTotalSeconds((if (z[2] == "-") -60 else 60) * (z[3].toInt() * 60 + z[4].toInt()))
                }
                LocalDateTime.of(n[0]!!, n[1]!!, n[2]!!, n[3] ?: 12, n[4] ?: 0, n[5] ?: 0).atZone(zone ?: ZoneId.systemDefault()).toInstant().toEpochMilli()
            } ?: wordDate.find(s)?.destructured?.let { (day, month, year, hour, minute) ->
                LocalDateTime.of(year.toInt(), months.indexOf(month.lowercase()) + 1, day.toInt(), hour.toInt(), minute.toInt()).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
            }
        } catch (_: DateTimeException) {
            null // no such day, or month
        }

        // "1h 5m", "45m", "01:02:00" (h:m:s) or "1:05" (h:m), in seconds
        fun duration(text: String): Double? {
            Regex("(\\d+):(\\d{2})(?::(\\d{2}))?").matchEntire(text.trim())?.destructured?.let { (h, m, s) -> return h.toDouble() * 3600 + m.toInt() * 60 + (s.toIntOrNull() ?: 0) }
            val parts = Regex("(\\d+)\\s*([hmsHMS])").findAll(text).toList()
            return if (parts.isEmpty()) null else parts.sumOf { it.groupValues[1].toDouble() * mapOf("h" to 3600, "m" to 60, "s" to 1).getValue(it.groupValues[2].lowercase()) }
        }

        private fun setType(text: String) = when (text.trim().lowercase()) {
            "w", "warmup" -> SetType.Warmup
            "d", "dropset" -> SetType.Drop
            "f", "failure" -> SetType.Failure
            else -> null
        }

        // RPE 8 is 2 reps in reserve. A half goes up, as the website's Math.round has it
        private fun rir(rpe: Double?) = rpe?.takeIf { it in 1.0..10.0 }?.let { floor(10 - it + 0.5).toInt() }

        private fun titleCase(get: (String) -> String) = Read(
            "${get("date")}|${get("workout name")}", get("workout name"), date(get("date")), duration(get("duration")), get("workout notes"), get("exercise name"),
            reps = get("reps").number, set = Row(get("weight").number ?: 0.0, type = setType(get("set order")), rir = rir(get("rpe").number)),
        )

        private fun snakeCase(get: (String) -> String): Read {
            val start = date(get("start_time"))
            val end = date(get("end_time"))
            return Read(
                "${get("start_time")}|${get("title")}", get("title"), start, if (start != null && end != null && end > start) (end - start) / 1000.0 else null,
                get("description"), get("exercise_title"), get("superset_id").trim(), reps = get("reps").number,
                set = Row(get("weight_kg").ifEmpty { get("weight_lbs") }.number ?: 0.0, type = setType(get("set_type")), rir = rir(get("rpe").number)),
            )
        }

        private fun ownKey(day: String, time: String, name: String) = "$day $time|$name"

        private fun own(get: (String) -> String): Read {
            val day = get("date").trim()
            val time = get("start time").trim()
            val name = get("workout").typed
            return Read(
                ownKey(day, time, name), name, date("$day $time"), duration(get("duration")), get("workout notes").typed, get("exercise").typed, get("superset").trim(),
                get("set").trim() == "1", get("notes").typed, get("reps").number,
                Row(get("weight (kg)").number ?: 0.0, 0, named<SetType>(get("set type")), get("rir").number?.toInt(), get("side").trim().ifEmpty { null }, get("body weight (kg)").number),
            )
        }

        // The sections after Workouts
        private fun readLog(sections: Map<String, List<List<String>>>): Log {
            fun <T> rows(title: String, read: (String, (String) -> String) -> T): List<T> {
                val table = sections[title].orEmpty()
                val header = Header(table.firstOrNull().orEmpty())
                return table.drop(1).map { cells ->
                    val date = header.of(cells, "date").trim()
                    if (!Regex("\\d{4}-\\d{2}-\\d{2}").matches(date)) throw CsvError(R.string.csv_bad_log_date, date, title)
                    read(date) { header.of(cells, it) }
                }
            }
            fun <T> need(value: T?): T = value ?: throw CsvError(R.string.csv_unreadable)
            return Log(
                rows("Calories") { date, get ->
                    DatedFood(
                        date, need(named<Meal>(get("meal"))), get("food").typed, need(get("kcal").number), need(get("protein (g)").number), need(get("carbs (g)").number),
                        need(get("fat (g)").number),
                    )
                },
                rows("Body weight") { date, get -> WeighIn(date, need(get("weight (kg)").number)) },
                rows("Water") { date, get -> DayWater(date, need(get("water (ml)").number).toInt()) },
                rows("Measurements") { date, get -> Tape(date, need(named<Tape.Part>(get("body part"))), need(get("measurement (cm)").number)) },
            )
        }
    }
}

private fun clockOf(date: String) = DateTimeFormatter.ofPattern("HH:mm").format(Instant.parse(date).atZone(ZoneId.systemDefault()))

// What's left to save of an export's other sections. A meal, or a day's number, already in the account stays as it is:
// food has no id to tell a second copy by, and a number may have been put right since. Over 10 years old is left out, as
// the API takes none
// shortcut: a request for each meal and each day's number; send them in batches, like workouts, if long logs take too long
class NewLog(log: CsvFile.Log, account: WholeLog, today: LocalDate = LocalDate.now()) {
    @Serializable
    data class FoodsOf(val date: String, val meal: Meal, val foods: List<Food>)

    private val oldest = "${today.minusDays(3650)}"
    var there = 0
        private set
    var old = 0
        private set

    private fun <T, K> left(list: List<T>, have: List<T>, date: (T) -> String, key: (T) -> K): List<T> {
        val known = have.map(key).toSet()
        return list.filter {
            val isThere = key(it) in known
            val isOld = !isThere && date(it) < oldest
            if (isThere) there++
            if (isOld) old++
            !isThere && !isOld
        }
    }

    // The API takes 30 foods at once: a bigger meal goes in parts
    val food = left(log.food, account.food, { it.date }) { it.date to it.meal }.groupBy { it.date to it.meal }
        .flatMap { (at, foods) -> foods.chunked(30).map { part -> FoodsOf(at.first, at.second, part.map { it.food }) } }
    val bodyWeights = left(log.bodyWeights, account.bodyWeights, { it.date }) { it.date }
    val water = left(log.water, account.water, { it.date }) { it.date }
    val measurements = left(log.measurements, account.measurements, { it.date }) { it.date to it.part }
}

// The library exercise each name in a file most likely is: its name and equipment have all of the words ("Overhead Press
// (Barbell)" is "Overhead Press", a barbell one), and the fewest words are in only one of the two names ("Squat (Barbell)"
// is "Barbell Squat"). A medium grip is the usual one, which other apps leave out. Left out: no match
// ours: R.raw.import_names, other apps' names that words alone get wrong, and ours, copied from the website by
// gym-web/src/appImport.test.jsx. One the library has itself (a member's own exercise) isn't looked up there
fun matchExercises(names: Collection<String>, library: List<LibraryExercise>, ours: Map<String, String>): Map<String, LibraryExercise> {
    fun words(name: String) = name.lowercase().replace(Regex("medium[- ]grip"), "").split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }.map { if (it.length > 3 && it.endsWith("s") && !it.endsWith("ss")) it.dropLast(1) else it }
    val known = library.map { Triple(it, words(it.name).toSet(), words(it.equipment.orEmpty())) }
    val inLibrary = library.map { it.name }.toSet()
    return names.mapNotNull { name ->
        val want = words(if (name in inLibrary) name else ours[name] ?: name).toSet()
        if (want.isEmpty()) null else known.filter { (_, has, equipment) -> equipment.containsAll(want - has) }
            .minByOrNull { (_, has) -> (want - has).size + (has - want).size }?.let { name to it.first }
    }.toMap()
}

// As POST /workouts takes it. ids: the library exercise each name is saved as, without the skipped ones. unnamed: what one
// with no name is called. null: nothing is left to save
fun CsvFile.Workout.toSend(unit: WeightUnit, ids: Map<String, Int>, unnamed: String): SentWorkout? {
    // The API's limits: up to 1000 kg, 50 sets an exercise, 50 exercises and 300 sets a workout
    var room = 300
    val kept = exercises.mapNotNull { e ->
        val id = ids[e.name] ?: return@mapNotNull null
        val sets = e.sets.map { SentSet(unit.toKg(it.weight), it.reps, it.rir, it.side, it.type, it.bodyWeightKg) }.filter { it.weightKg in 0.0..1000.0 }.take(min(50, room))
        room -= sets.size
        if (sets.isEmpty()) null else e.superset to SentExercise(id, e.notes.clean(keepLines = true).take(500), false, sets)
    }.take(50)
    if (kept.isEmpty()) return null
    return SentWorkout(
        importId, null, name.clean(keepLines = false).take(200).ifEmpty { unnamed }, "${Instant.ofEpochMilli(start)}", notes.clean(keepLines = true).take(2000),
        durationSec?.takeIf { it > 0 }?.let { min(86400.0, it).roundToInt() },
        kept.mapIndexed { k, (superset, e) -> e.copy(supersetWithNext = superset.isNotEmpty() && kept.getOrNull(k + 1)?.first == superset) },
    )
}

// Made from its start and name, so importing the file again, here or on the website, saves each workout once
val CsvFile.Workout.importId: String
    get() {
        val hex = MessageDigest.getInstance("SHA-256").digest("import|$start|$name".toByteArray()).take(16).joinToString("") { "%02x".format(it) }
        return listOf(0..7, 8..11, 12..15, 16..19, 20..31).joinToString("-") { hex.substring(it) }
    }

// Writing

// One CSV for Excel or a sheet, in five sections: a title row, its headings, then a row for each set, food, weigh-in, day's
// water and measurement, with a blank row between. The import above reads it back
fun WholeLog.csv(): String {
    // Text that starts like a formula gets a ' so a spreadsheet shows it rather than running it
    fun safe(text: String?) = text.orEmpty().let { if (it.isNotEmpty() && it[0] in "=+-@\t\r") "'$it" else it }
    fun length(sec: Int?) = if (sec == null) "" else "%d:%02d:%02d".format(java.util.Locale.ROOT, sec / 3600, sec / 60 % 60, sec % 60)
    fun cell(text: String) = if (text.any { it in ",\"\r\n" }) "\"${text.replace("\"", "\"\"")}\"" else text

    // On a bodyweight set, Weight is what was added and Body weight the member's. Notes are on the first set only
    val sets = workouts.flatMap { w ->
        val ids = w.exercises.indices.fold(emptyList<Int>()) { ids, i -> ids + if (i > 0 && w.exercises[i - 1].supersetWithNext) ids[i - 1] else i }
        w.exercises.flatMapIndexed { k, e ->
            val together = if (ids.count { it == ids[k] } > 1) "${ids[k] + 1}" else ""
            e.sets.mapIndexed { i, s ->
                listOf(
                    "${dayOf(w.date)}", safe(w.name), safe(e.name), "${i + 1}", s.type?.csvName.orEmpty(), s.side.orEmpty(), plain(s.weightKg), s.bodyWeightKg?.let(::plain).orEmpty(),
                    "${s.reps}", s.rir?.toString().orEmpty(), if (i == 0) safe(e.notes) else "", clockOf(w.date), length(w.durationSec), together, if (k == 0 && i == 0) safe(w.notes) else "",
                )
            }
        }
    }
    val sections = listOf(
        listOf(
            listOf("Workouts"),
            listOf("Date", "Workout", "Exercise", "Set", "Set type", "Side", "Weight (kg)", "Body weight (kg)", "Reps", "RIR", "Notes", "Start time", "Duration", "Superset", "Workout notes"),
        ) + sets,
        listOf(listOf("Calories"), listOf("Date", "Meal", "Food", "kcal", "Protein (g)", "Carbs (g)", "Fat (g)")) +
            food.map { listOf(it.date, it.meal.csvName, safe(it.name), plain(it.kcal), plain(it.proteinG), plain(it.carbsG), plain(it.fatG)) },
        listOf(listOf("Body weight"), listOf("Date", "Weight (kg)")) + bodyWeights.map { listOf(it.date, plain(it.kg)) },
        listOf(listOf("Water"), listOf("Date", "Water (ml)")) + water.map { listOf(it.date, "${it.ml}") },
        listOf(listOf("Measurements"), listOf("Date", "Body part", "Measurement (cm)")) + measurements.map { listOf(it.date, it.part.csvName, plain(it.cm)) },
    )
    return sections.joinToString("\r\n\r\n") { rows -> rows.joinToString("\r\n") { row -> row.joinToString(",", transform = ::cell) } }
}
