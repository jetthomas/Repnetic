package com.jetthomas.repnetic

import com.jetthomas.repnetic.WeightUnit.kg
import com.jetthomas.repnetic.WeightUnit.lb
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

// What the website makes of the same examples, written by gym-web/src/appTraining.test.jsx
@Serializable
private data class TrainingCases(
    val library: List<LibraryExercise>, val plans: List<Plan>, val oneSided: List<JsonArray>, val suggestions: List<Suggested>, val warmups: List<Warmups>,
    val plates: List<Plates>, val durations: List<JsonArray>, val streak: Streak, val week: Totals, val shades: List<JsonArray>, val next: List<Next>,
    val draft: KeptDraft, val merged: Merged, val decisions: List<Decision>, val edited: Edited, val warmed: List<String>, val sided: List<String>,
) {
    @Serializable
    data class Plan(val goal: String, val split: String, val bodyweight: Boolean, val `is`: List<NewRoutine>)
    @Serializable
    data class Suggested(val name: String, val has: List<String>, val day: String?, val `is`: List<List<String>>)
    @Serializable
    data class Row(val weight: Double, val reps: Int)
    @Serializable
    data class Warmups(val work: Double, val unit: WeightUnit, val `is`: List<Row>)
    @Serializable
    data class Plates(val weight: Double, val bar: Double, val top: Double, val total: Double, val side: List<Double>)
    @Serializable
    data class Streak(val days: List<String>, val `is`: Int, val next: Int)
    @Serializable
    data class Totals(val workouts: Int, val sets: Int, val durationSec: Int)
    @Serializable
    data class Next(val names: List<String>, val `is`: String?, val last: String?)
    @Serializable
    data class Sent(val name: String, val date: String, val notes: String, val durationSec: Int?, val exercises: List<SentExercise>)
    @Serializable
    data class KeptDraft(val body: Draft, val sent: Sent)
    @Serializable
    data class Merged(val mine: Draft, val theirs: Draft, val base: Draft, val `is`: List<JsonArray>)
    @Serializable
    data class Decision(val name: String, val mine: Draft?, val base: Draft?, val theirs: Draft?, val finished: Boolean, val discarded: Boolean, val `is`: String)
    @Serializable
    data class Edited(val workout: WorkoutDetail, val minutes: String, val sent: Sent, val volume: Double)
}

class TrainingTest {
    private val cases = json.decodeFromString<TrainingCases>(File("src/test/resources/training-cases.json").readText())
    private val training = json.decodeFromString<Training>(File("src/main/res/raw/training.json").readText())

    private fun same(sent: SentWorkout, site: TrainingCases.Sent) {
        assertEquals(site.name, sent.name)
        assertEquals(Instant.parse(site.date), Instant.parse(sent.date))
        assertEquals(site.notes, sent.notes)
        assertEquals(site.durationSec, sent.durationSec)
        assertEquals(site.exercises, sent.exercises)
    }

    @Test fun `plans are the website's`() {
        for (plan in cases.plans) {
            val made = training.plan(plan.goal, plan.split, if (plan.bodyweight) "bodyweight" else "gym", cases.library)
            assertEquals(plan.`is`, made.map { newRoutine(it.name, it.rows, kg) })
        }
    }

    @Test fun `suggestions are the website's`() {
        for (s in cases.suggestions) {
            val (day, found) = Suggestions.find(s.has.mapNotNull { name -> cases.library.find { it.name == name }?.id }, cases.library, s.name)
            assertEquals(s.day, day)
            assertEquals(s.name, s.`is`, found.map { listOf(it.exercise.name, it.why) })
        }
    }

    @Test fun `the bar is loaded as on the website`() {
        for (w in cases.warmups) assertEquals(w.`is`.map { Warmup(it.weight, it.reps) }, warmupsTo(w.work, w.unit.bars[0], w.unit))
        for (p in cases.plates) {
            val side = platesEachSide(p.weight, p.bar, kg.plates.filter { it <= p.top })
            assertEquals(p.side, side)
            assertEquals(p.total, loaded(side, p.bar), 0.0)
        }
    }

    @Test fun `the dashboard's numbers are the website's`() {
        val today = LocalDate.of(2026, 12, 30)
        val trained = cases.streak.days.map(LocalDate::parse).toSet()
        assertEquals(cases.streak.`is`, Week.streak(trained, today))
        assertEquals(cases.streak.next, Week.streak(trained, LocalDate.of(2027, 1, 13)))
        assertEquals(0, Week.streak(emptySet(), today))
        fun at(date: String, hour: Int) = "${LocalDate.parse(date).atTime(hour, 0).atZone(java.time.ZoneId.systemDefault()).toInstant()}"
        val week = Week.totals(listOf(
            PastWorkout(1, "", at("2026-12-30", 8), 3000, 10), PastWorkout(2, "", at("2026-12-24", 8), null, 5), PastWorkout(3, "", at("2026-12-23", 23), 60, 99),
        ), today)
        assertEquals(cases.week.run { Week.Totals(workouts, sets, durationSec) }, week)
        for ((sets, shade) in cases.shades) assertEquals(shade.jsonPrimitive.double, Week.shade(sets.jsonPrimitive.double).toDouble(), 1e-6)
        assertEquals("2026-12-28", "${Week.days(today).first()}")
        val month = Week.month(YearMonth.of(2026, 12))
        assertEquals(35, month.size)
        assertEquals(listOf(null, "2026-12-01"), month.take(2).map { it?.toString() })
        assertEquals("2026-12-31", "${month[31]}")
    }

    @Test fun `the next routine is the website's`() {
        val done = listOf(" push " to "2026-12-28T08:00:00Z", "Pull" to "2026-12-26T08:00:00Z", "Push" to "2026-12-20T08:00:00Z")
            .mapIndexed { i, (name, date) -> PastWorkout(i, name, date, null, 1) }
        for (n in cases.next) {
            val next = nextRoutine(n.names.mapIndexed { i, name -> Routine(i, name, listOf(Routine.Item(1, "", sets = 1, supersetWithNext = false)), false) }, done)
            assertEquals(n.`is`, next?.first?.name)
            assertEquals(n.last, next?.second?.date)
        }
    }

    @Test fun `a workout from the website goes on here`() {
        val body = cases.draft.body
        same(body.toSend("Workout"), cases.draft.sent)
        val again = draftOf(body.asText)!!
        assertEquals(body.asText, again.asText)
        assertEquals(listOf(45.0, 10.0, 10.0), again.exercises[0].plates)
        assertEquals(9, again.exercises[2].from)
        assertTrue("00000000-0000-4000-8000-000000000001" in again.asText)
        assertTrue("editingId" !in Draft.editing(cases.edited.workout, kg).asText)
    }

    @Test fun `two devices are settled as on the website`() {
        val m = cases.merged
        assertEquals(
            m.`is`.map { (id, reps) -> id.jsonPrimitive.int to reps.jsonArray.map { it.jsonPrimitive.content } },
            m.mine.merged(m.theirs, m.base).exercises.map { e -> e.exerciseId to e.sets.map { if (it.done) it.reps else "" } },
        )
        for (d in cases.decisions) assertEquals(d.name, d.`is`, decide(d.mine, d.base, d.theirs, d.finished || d.discarded).name.lowercase())
    }

    @Test fun `a saved workout is edited as on the website`() {
        val draft = Draft.editing(cases.edited.workout, lb)
        assertEquals(cases.edited.minutes, draft.minutes)
        same(draft.toSend("Workout"), cases.edited.sent)
        assertEquals(cases.edited.volume, cases.edited.workout.volumeKg, 0.0)
    }

    @Test fun `warm-ups, sides and swaps`() {
        val bench = cases.draft.body.exercises[0]
        assertEquals(cases.warmed, bench.addWarmups(listOf(Warmup(45.0, 10))).sets.map { if (it.type == SetType.Warmup) "warmup" else "" })
        val sided = bench.withSides(true)
        assertEquals(cases.sided, sided.sets.map { it.reps + it.side.orEmpty() })
        assertEquals(bench.sets.map { it.reps }, sided.withSides(false).sets.map { it.reps })

        for ((name, yes) in cases.oneSided) assertEquals(yes.jsonPrimitive.content.toBoolean(), training.isOneSided(name.jsonPrimitive.content))
        val squat = cases.library.first { it.name == "Barbell Squat" }
        val old = WorkExercise(exerciseId = squat.id, name = squat.name, withNext = true, sets = listOf(WorkSet(type = SetType.Warmup), WorkSet(), WorkSet()))
        val new = old.swappedFor(cases.library.first { it.name == "Leg Press" })
        assertEquals(Triple(2, true, squat.id), Triple(new.sets.size, new.withNext, new.from))
        assertEquals(squat.id, training.standIns(new, cases.library).first().id) // the way back
        assertTrue(training.standIns(old, cases.library).isNotEmpty())
        val last = listOf(LastSet(type = SetType.Warmup), LastSet(80.0, 8, side = "L"), LastSet(80.0, 8, side = "R"))
        val filled = new.fillIn(Bests(previous = last), rows = 2)
        assertEquals(listOf("L", "R", "L", "R"), filled.sets.map { it.side })
        assertEquals(80.0, filled.previous(0)!!.weightKg!!, 0.0)
    }

    @Test fun `a past workout's name follows its date`() {
        fun at(date: String) = LocalDate.parse(date).atTime(12, 0).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        val now = at("2026-12-30")
        val past = Draft.newPast(kg, now) { "${dayOf(it)}" }.copy(bodyKg = 80.0).happened(at("2026-12-24"), now) { "${dayOf(it)}" }
        assertEquals("2026-12-24" to null, past.name to past.bodyKg)
        val legs = past.copy(name = "Legs").happened(at("2027-12-24"), now) { "${dayOf(it)}" }
        assertEquals("Legs" to now, legs.name to legs.startedAt)
        assertNotNull(legs.asPast().clientId)
    }

    @Test fun `dragged ones land in the nearest gap`() {
        val others = listOf(1, 2, 1)
        assertEquals(Landing(0, 0), landing(-0.3, others))
        assertEquals(Landing(1, 1), landing(0.6, others))
        assertEquals(Landing(1, 1), landing(1.9, others)) // nearer the gap before the superset than the one after it
        assertEquals(Landing(2, 3), landing(2.2, others))
        assertEquals(Landing(3, 4), landing(9.0, others))
        val list = listOf(1, 2, 3, 4).map { RoutineRow(it, "E$it", withNext = it == 2) }
        assertEquals(listOf(0..0, 1..2, 3..3), list.groups)
        val first = list.landed(list[2].key, 0) // a superset goes as one
        assertEquals(listOf(2, 3, 1, 4), first.map { it.exerciseId })
        val last = first.landed(first[2].key, 2)
        assertEquals(listOf(2, 3, 4, 1), last.map { it.exerciseId })
        assertEquals(listOf(true, false, false, false), last.map { it.withNext })
    }
}
