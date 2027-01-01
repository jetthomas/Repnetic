package com.jetthomas.repnetic

import java.time.LocalDate
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

// What the website makes of the same files, written by gym-web/src/appImport.test.jsx
@Serializable
private class ImportCases(
    val today: String, val files: List<File>, val library: List<Item>, val matched: List<List<String?>>, val ids: Map<String, Int>, val bodies: List<Body>, val importId: Id,
    val account: WholeLog, val exported: String, val fresh: List<Int>, val log: Log,
) {
    @Serializable
    class File(val name: String, val text: String, @SerialName("is") val found: Found)
    @Serializable
    class Found(val error: String? = null, val unit: WeightUnit? = null, val skipped: Int = 0, val log: CsvFile.Log? = null, val workouts: List<Workout> = emptyList())
    @Serializable
    class Workout(val key: String = "", val name: String, val start: String, val durationSec: Double? = null, val notes: String, val exercises: List<CsvFile.Exercise>) {
        val it get() = CsvFile.Workout(key, name, at(start), durationSec, notes, exercises)
    }
    @Serializable
    class Body(val workout: Workout, val unit: WeightUnit, @SerialName("is") val sent: Sent? = null)
    @Serializable
    data class Sent(val name: String, val date: String, val notes: String, val durationSec: Int? = null, val exercises: List<SentExercise>)
    @Serializable
    class Item(val id: Int, val name: String, val equipment: String? = null)
    @Serializable
    class Id(val start: Long, val name: String, @SerialName("is") val id: String)
    @Serializable
    class Log(val all: CsvFile.Log, @SerialName("is") val left: Left)
    @Serializable
    class Left(
        val food: List<NewLog.FoodsOf>, val bodyWeights: List<WeighIn>, val water: List<DayWater>, val measurements: List<Tape>, val there: Int, val old: Int,
    )
}

// "2026-05-11T18:30:00" as this computer's clock shows it, or with a zone of its own
private fun at(text: String) = CsvFile.date(text.replace(Regex("\\.\\d+Z$"), "Z"))!!

class ImportTest {
    private val cases = json.decodeFromString<ImportCases>(javaClass.getResource("/import-cases.json")!!.readText())
    private val account = cases.account.let { log -> log.copy(workouts = log.workouts.map { it.copy(date = "${java.time.Instant.ofEpochMilli(at(it.date))}") }) }

    @Test
    fun `files read as on the website`() {
        for (file in cases.files) {
            val found = try {
                CsvFile.read(file.text)
            } catch (_: CsvError) {
                null
            }
            assertEquals(file.name, file.found.error != null, found == null)
            if (found == null) continue
            assertEquals(file.name, file.found.unit, found.unit)
            assertEquals(file.name, file.found.skipped, found.skipped)
            assertEquals(file.name, file.found.log, found.log)
            assertEquals(file.name, file.found.workouts.map { it.it }, found.workouts)
        }
        assertEquals(cases.files.first { it.name == "example" }.text, CsvFile.EXAMPLE)
    }

    @Test
    fun `names match the library`() {
        val ours = json.decodeFromString<Map<String, String>>(java.io.File("src/main/res/raw/import_names.json").readText())
        val found = matchExercises(cases.matched.map { it[0]!! }, cases.library.map { LibraryExercise(it.id, it.name, it.equipment, emptyList(), emptyList()) }, ours)
        for ((name, match) in cases.matched) assertEquals(name, match, found[name!!]?.name)
    }

    @Test
    fun `imported workouts keep to the API's limits`() {
        for (body in cases.bodies) {
            val sent = body.workout.it.toSend(body.unit, cases.ids, "Imported workout")
            assertEquals(body.sent?.let { it.copy(date = "${java.time.Instant.ofEpochMilli(at(it.date))}") }, sent?.let { ImportCases.Sent(it.name, it.date, it.notes, it.durationSec, it.exercises) })
        }
        assertEquals(cases.importId.id, CsvFile.Workout(name = cases.importId.name, start = cases.importId.start, durationSec = null, notes = "", exercises = emptyList()).importId)
    }

    @Test
    fun `only what is missing is imported`() {
        val own = CsvFile.read(cases.exported)
        assertEquals(cases.fresh[0], own.newWorkouts(account).size)
        assertEquals(cases.fresh[1], CsvFile(own.workouts.map { it.copy(key = it.key + "!") }, null, 0, null).newWorkouts(account).size)
        val new = NewLog(cases.log.all, account, LocalDate.parse(cases.today))
        val want = cases.log.left
        assertEquals(want.food, new.food)
        assertEquals(want.bodyWeights, new.bodyWeights)
        assertEquals(want.water, new.water)
        assertEquals(want.measurements, new.measurements)
        assertEquals(want.there to want.old, new.there to new.old)
    }

    @Test
    fun `the export is the website's`() = assertEquals(cases.exported, account.csv())

    @Test
    fun `years of training read quickly`() {
        val rows = (0 until 20_000).joinToString("\n") { "2026-05-${10 + it / 1000} 18:30,Day ${it / 20},1h 5m,Bench Press,1,80,8,8,ok" }
        val started = System.nanoTime()
        assertEquals(20_000, CsvFile.read("Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,RPE,Workout Notes\n$rows").names["Bench Press"])
        assertTrue(System.nanoTime() - started < 10e9)
    }
}
