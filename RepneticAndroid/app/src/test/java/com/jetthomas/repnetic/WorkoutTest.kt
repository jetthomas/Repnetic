package com.jetthomas.repnetic

import com.jetthomas.repnetic.WeightUnit.kg
import com.jetthomas.repnetic.WeightUnit.lb
import java.io.File
import java.time.LocalDate
import java.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

private const val START = 1_800_000_000_000

private fun exercise(vararg sets: WorkSet, equipment: String = "barbell", withNext: Boolean = false, bests: Bests = Bests(), id: Int = 1) =
    WorkExercise(exerciseId = id, name = "E$id", equipment = equipment, withNext = withNext, unilateral = sets.any { it.side != null }, sets = sets.toList()).with(bests)

private fun draft(vararg exercises: WorkExercise, bodyKg: Double? = null) =
    Draft(name = " Push ", startedAt = START, unit = kg, bodyKg = bodyKg, exercises = exercises.toList())

private fun done(weight: String, reps: String, type: SetType? = null, after: Int = 60) =
    WorkSet(weight = weight, reps = reps, done = true, doneAt = START + after * 1000, type = type)

// The same cases as the iPhone's WorkoutTests.swift
class WorkoutTest {
    @Test fun `only ticked sets are sent`() {
        val workout = draft(
            exercise(done("80", "8"), WorkSet(weight = "80", reps = "8"), withNext = true),
            exercise(WorkSet(), withNext = true, id = 2), // nothing ticked, so it goes and the superset closes over it
            exercise(done("10", "12", after = 300), equipment = "dumbbell", id = 3),
            exercise(done("0", "9"), equipment = "body only", id = 4),
            bodyKg = 78.0,
        )
        val sent = workout.toSend("Workout")
        assertEquals("Push", sent.name)
        assertEquals("2027-01-15T08:00:00Z", sent.date)
        assertEquals(300, sent.durationSec)
        assertEquals(listOf(1, 3, 4), sent.exercises.map { it.exerciseId })
        assertEquals(listOf(true, false, false), sent.exercises.map { it.supersetWithNext })
        assertEquals(listOf(SentSet(80.0, 8)), sent.exercises[0].sets)
        assertEquals(78.0, sent.exercises[2].sets[0].bodyWeightKg!!, 0.0)
        assertEquals(1, workout.unticked)
        assertEquals("Workout", workout.copy(name = " ").toSend("Workout").name)
        assertEquals("""{"weightKg":80.0,"reps":8,"type":"warmup"}""", json.encodeToString(SentSet(80.0, 8, type = SetType.Warmup)))
    }

    @Test fun `a shared workout's sets and muscles`() {
        assertEquals("80 kg × 8", SentSet(80.0, 8).short(kg, "BW"))
        assertEquals("BW + 10 kg × 8", SentSet(10.0, 8, bodyWeightKg = 78.0).short(kg, "BW"))
        assertEquals("BW × 8", SentSet(0.0, 8, bodyWeightKg = 78.0).short(kg, "BW"))
        fun did(id: Int, type: SetType? = null) = WorkoutDetail.Exercise(id, "", supersetWithNext = false, sets = listOf(SentSet(80.0, 8, type = type)))
        val workout = WorkoutDetail(1, "", "2026-12-30T00:00:00Z", sets = 2, exercises = listOf(did(1), did(2), did(3, SetType.Warmup)))
        fun known(id: Int, main: String, also: String) = LibraryExercise(id, "", primaryMuscles = listOf(main), secondaryMuscles = listOf(also))
        val library = listOf(known(1, "chest", "triceps"), known(2, "triceps", "chest"), known(3, "calves", "abs"))
        assertEquals(mapOf("chest" to 1f, "triceps" to 1f), workout.shades(library)) // never dimmed again, and none from a warm-up
        assertTrue(workout.shades(emptyList()).isEmpty())
    }

    @Test fun `pounds survive the round trip`() {
        assertEquals(176.4, lb.fromKg(80.0), 0.0)
        assertEquals(80.0, WorkSet(weight = "176.4", kg = 80.0).exactKg(lb), 0.0) // not 80.014
        assertEquals(61.235, WorkSet(weight = "135").exactKg(lb), 0.0)
        assertEquals(81.647, WorkSet(weight = "180", kg = 80.0).exactKg(lb), 0.0)
    }

    @Test fun `blank boxes take the target, then last time`() {
        val last = Bests(previous = listOf(LastSet(40.0, 8, type = SetType.Warmup), LastSet(77.5, 7)))
        val plain = exercise(WorkSet(type = SetType.Warmup), WorkSet(), bests = last)
        assertEquals("77.5", plain.filled(1, kg).weight)
        val target = plain.copy(targetKg = 80.0)
        assertEquals("40", target.filled(0, kg).weight) // a warm-up has no target
        assertEquals("80", target.filled(1, kg).weight)
        assertEquals("7", target.filled(1, kg).reps)
        assertEquals("82.5", target.copy(next = NextLift(80.0, true)).filled(1, kg).weight)
        assertFalse(exercise(WorkSet()).filled(0, kg).isValid(kg))
        assertTrue(exercise(WorkSet(reps = "5"), equipment = "body only").filled(0, kg).isValid(kg))
    }

    @Test fun `what can be ticked`() {
        assertTrue(WorkSet(weight = "1000", reps = "1000").isValid(kg))
        assertFalse(WorkSet(weight = "1000.5", reps = "5").isValid(kg))
        assertTrue(WorkSet(weight = "2204.6", reps = "5").isValid(lb))
        assertFalse(WorkSet(weight = "80", reps = "0").isValid(kg))
        assertFalse(WorkSet(weight = "80", reps = "99999999999").isValid(kg))
        assertEquals("82.5", cleanWeight("82,5"))
        assertNull(cleanWeight(".5"))
        assertNull(cleanWeight("80.."))
        assertNull(cleanReps("8a"))
    }

    @Test fun `records beat the best and this workout`() {
        val best = Bests(e1rmKg = 100.0, bodyweightReps = 10)
        assertTrue(draft(exercise(done("80", "8"), bests = best)).isPR(0, 0)) // 101.3
        assertFalse(draft(exercise(done("80", "7"), bests = best)).isPR(0, 0)) // 98.7
        assertFalse(draft(exercise(done("85", "8"), WorkSet(weight = "80", reps = "8"), bests = best)).isPR(0, 1))
        assertFalse(draft(exercise(done("90", "8", SetType.Warmup), bests = best)).isPR(0, 0))
        assertFalse(draft(exercise(done("80", "8"))).isPR(0, 0)) // a first time
        assertTrue(draft(exercise(done("0", "11"), equipment = "body only", bests = best)).isPR(0, 0))
    }

    @Test fun `a tick moves round the superset`() {
        val workout = draft(exercise(done("1", "1"), WorkSet(), withNext = true), exercise(WorkSet(), WorkSet(), id = 2), exercise(WorkSet(), id = 3))
        assertEquals(1, workout.openAfter(0, 0))
        val ticked = workout.withExercise(workout.exercises[1].id) { e -> e.withSet(0) { it.copy(done = true) } }
        assertEquals(0, ticked.openAfter(1, 0))
        assertEquals(2, ticked.openAfter(2, 0))
    }

    @Test fun `moving keeps supersets together`() {
        fun Draft.order() = exercises.map { it.exerciseId } to exercises.map { it.withNext }
        val workout = draft(exercise(withNext = true), exercise(id = 2), exercise(id = 3)).run { copy(exercises = exercises.moved(2, -1)) }
        assertEquals(listOf(3, 1, 2) to listOf(false, true, false), workout.order())
        val swapped = workout.copy(exercises = workout.exercises.moved(2, -1))
        assertEquals(listOf(3, 2, 1) to listOf(false, true, false), swapped.order())
        assertEquals(listOf(3, 2) to listOf(false, false), swapped.copy(exercises = swapped.exercises.takeOut(2)).order())
        assertEquals(swapped.exercises, swapped.exercises.moved(0, -1))
    }

    @Test fun `sets are numbered and put back`() {
        val e = exercise(
            WorkSet(type = SetType.Warmup), WorkSet(side = "L"), WorkSet(side = "R"), WorkSet(side = "L"),
            bests = Bests(previous = listOf(LastSet(1.0, 1), LastSet(2.0, 2))),
        )
        assertEquals(listOf("W", "1L", "1R", "2L"), e.sets.indices.map(e::label))
        val without = e.removeSet(0)
        assertEquals(2.0, without.previous(0)!!.weightKg!!, 0.0)
        assertEquals(e, without.putBack(e.sets[0], e.previous(0), 0))
        assertEquals(listOf("L", "R"), e.addSet().sets.takeLast(2).map { it.side })
    }

    @Test fun `plates on the bar`() {
        fun side(weight: Double, unit: WeightUnit) = platesEachSide(weight, unit.bars[0], unit.plates)
        assertEquals(listOf(25.0, 5.0), side(80.0, kg))
        assertEquals(listOf(25.0, 15.0), side(100.0, kg))
        assertEquals(listOf(20.0), side(61.0, kg))
        assertEquals(emptyList<Double>(), side(0.0, kg))
        assertEquals(listOf(45.0), side(135.0, lb))
    }

    @Test fun `dates of birth`() {
        fun error(d: String, m: String, y: String) = BirthDate(d, m, y).error(LocalDate.of(2026, 12, 29))
        assertNull(error("7", "5", "1990"))
        assertEquals("1990-05-07", "${BirthDate("7", "5", "1990").date}")
        assertNull(error("29", "12", "2010")) // 16 today
        assertEquals(R.string.birth_date_young, error("30", "12", "2010"))
        assertEquals(R.string.birth_date_wrong, error("31", "02", "1990"))
        assertEquals(R.string.birth_date_wrong, error("17", "05", "90"))
        assertEquals(R.string.birth_date_missing, error("", "05", "1990"))
    }

    @Test fun `the newer policy isn't asked for again`() {
        val policy = json.decodeFromString<Policy>(File("src/main/res/raw/privacy.json").readText())
        assertTrue(policy.isDue(null))
        assertTrue(policy.isDue("2020-01-01"))
        assertFalse(policy.isDue(policy.version))
        assertFalse(policy.isDue("2099-01-01"))
    }

    @Test fun `the member's id is read from their token`() {
        val body = Base64.getUrlEncoder().withoutPadding().encodeToString("""{"sub":"42","exp":1}""".toByteArray())
        assertEquals("42", userIdIn("head.$body.sign"))
        assertNull(userIdIn("not a token"))
        assertNull(userIdIn("a.%%%.c"))
    }

    @Test fun `the best exercises come first in a search`() {
        fun e(id: Int, name: String) = LibraryExercise(id, name, null, listOf(if (id == 3) "chest" else "legs"), emptyList())
        val library = listOf(e(1, "Front Squat"), e(2, "Squat Jump"), e(3, "Squat"))
        assertEquals(listOf(3, 2, 1), search(library, " squat ", "").map { it.id })
        assertEquals(listOf(2, 1), search(library, "squat", "legs").map { it.id })
    }
}

// The finished workouts still to send: nothing may be lost, or sent as someone else
class WorkoutsTest {
    @get:Rule val folder = TemporaryFolder()
    private val scope = CoroutineScope(Dispatchers.Unconfined)
    private val sent = mutableListOf<SentWorkout>()
    private var answer: () -> Unit = {}

    @After fun stop() = scope.cancel()

    private fun open(member: String = "1") = Workouts(scope, Kept(folder.root), member, null, { id, args -> "$id ${args.joinToString()}" }) { method, _, body, _ ->
        if (method == "POST") {
            answer()
            sent += json.decodeFromString<SentWorkout>(body!!)
            "{}"
        } else throw ApiError(null, null)
    }

    private fun Workouts.log() {
        start()
        change { it.copy(exercises = listOf(exercise(done("80", "8")))) }
        assertTrue(finish())
    }

    @Test fun `with no signal it waits, through a restart, and goes once`() {
        answer = { throw ApiError(null, null) }
        val workouts = open()
        workouts.log()
        assertNull(workouts.draft)
        assertEquals(1, workouts.stillToSend)
        answer = {}
        assertEquals(0, open("2").stillToSend) // another member on this phone doesn't send it
        val reopened = open()
        assertNull(reopened.draft)
        reopened.send()
        assertEquals(listOf(workouts.waiting[0].workout), sent)
        assertEquals(0, reopened.stillToSend)
        assertEquals(0, open().stillToSend)
    }

    @Test fun `today fills in once, for the day's first workout`() {
        assertTrue(Kept(folder.root).write("days-1", listOf("2026-01-05")))
        answer = { throw ApiError(null, null) } // no signal: it counts all the same
        val workouts = open()
        workouts.log()
        assertTrue(workouts.fillsToday)
        assertTrue(LocalDate.now() in workouts.days!!)
        workouts.fillsToday = false
        workouts.log()
        assertFalse(workouts.fillsToday)
        workouts.start()
        workouts.change { it.copy(startedAt = it.startedAt - 3 * 86_400_000, exercises = listOf(exercise(done("80", "8")))) }
        assertTrue(workouts.finish())
        assertFalse(workouts.fillsToday) // another day's
        assertEquals(workouts.days, open().days)
    }

    @Test fun `a refused one is kept to fix or delete, and doesn't hold up the next`() {
        answer = { throw ApiError(400, "One of these exercises was deleted.") }
        val workouts = open()
        workouts.log()
        answer = {}
        workouts.log()
        assertEquals(1, sent.size)
        assertEquals("One of these exercises was deleted.", open().refused!!.why)
        val id = workouts.refused!!.workout.clientId
        workouts.reopen(workouts.refused!!)
        assertTrue(workouts.draft!!.past) // its clock would run from days ago
        assertNull(workouts.refused)
        assertTrue(workouts.finish())
        assertTrue(sent[1].clientId != id) // the old one is over on their other devices
    }

    @Test fun `a busy server or an old login keeps it for later`() {
        for (status in listOf(401, 429, 500, 503)) {
            answer = { throw ApiError(status, null) }
            val workouts = open("m$status")
            workouts.log()
            assertEquals("$status", 1, workouts.stillToSend)
        }
    }

    @Test fun `a workout in progress survives a restart, and a finished one stays finished`() {
        val workouts = open()
        workouts.start()
        workouts.change { it.copy(notes = "Felt \"good\"\n💪") }
        assertEquals(workouts.draft, open().draft)
        assertNotNull(workouts.draft)
        workouts.discard()
        workouts.change { it.copy(name = "typed as the screen closed") }
        assertNull(workouts.draft)
        assertNull(open().draft)
    }

    @Test fun `an edited workout opens as edited, though the lists won't load`() = runBlocking {
        var saved = WorkoutDetail(5, "Push", "2026-12-28T10:00:00Z", sets = 1, exercises = listOf(WorkoutDetail.Exercise(1, "Bench", supersetWithNext = false, sets = listOf(SentSet(80.0, 8)))))
        val workouts = Workouts(scope, Kept(folder.root), "1", null, { _, _ -> "" }) { method, path, body, _ ->
            if (path != "/workouts/5") throw ApiError(null, null)
            if (method == "PUT") saved = saved.copy(name = json.decodeFromString<SentWorkout>(body!!).name)
            json.encodeToString(saved)
        }
        workouts.edit(workouts.detail(5), TabName.Home)
        workouts.change { it.copy(name = "Heavy push") }
        workouts.saveEdit()
        assertEquals("Heavy push", workouts.detail(5).name)
    }

    @Test fun `half a file is no file`() {
        File(folder.root, "draft-1.json").writeText("""{"clientId":"a","na""")
        assertNull(open().draft)
    }
}
