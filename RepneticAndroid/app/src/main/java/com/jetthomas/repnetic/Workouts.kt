package com.jetthomas.repnetic

import android.content.Context
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import java.io.File
import java.io.FileInputStream
import java.io.IOException
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.concurrent.Executors
import kotlin.reflect.KProperty
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json

val json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
}

// The API's answer, or an error when it isn't what it should be
inline fun <reified T> readAnswer(text: String): T = try {
    json.decodeFromString(text)
} catch (_: SerializationException) {
    throw ApiError(200, null)
}

private val disk = Executors.newSingleThreadExecutor()

// Small files kept on this phone, so a dead battery or no signal loses nothing
class Kept(val dir: File) {
    inline fun <reified T> read(name: String): T? = try {
        json.decodeFromString<T>(File(dir, "$name.json").readText())
    } catch (_: IOException) {
        null
    } catch (_: SerializationException) {
        null
    }

    inline fun <reified T> write(name: String, value: T): Boolean = writeText(name, json.encodeToString(value))

    // False when the phone is full. Written beside it, then swapped in, so it's never half a file. Android may hold both
    // in memory for a while, so it's told to put the text on the disk now: on its own thread, as typing in a box saves too
    fun writeText(name: String, text: String): Boolean = try {
        val new = File(dir, "$name.new")
        val file = File(dir, "$name.json")
        new.writeText(text)
        new.renameTo(file).also {
            disk.execute {
                try {
                    FileInputStream(file).use { it.fd.sync() }
                } catch (_: IOException) { // removed since
                }
            }
        }
    } catch (_: IOException) {
        false
    }

    fun remove(name: String) {
        File(dir, "$name.json").delete()
    }

    // Every file of a member who deleted their account
    fun removeAll(userId: String) {
        dir.listFiles()?.filter { it.name.endsWith("-$userId.json") }?.forEach { it.delete() }
    }
}

@Serializable
data class Routine(val id: Int, val name: String, val exercises: List<Item>, val fromPt: Boolean) {
    @Serializable
    data class Item(
        val exerciseId: Int, val name: String, val equipment: String? = null, val sets: Int, val reps: Int? = null,
        val weightKg: Double? = null, val rir: Int? = null, val supersetWithNext: Boolean,
    )

    companion object {
        const val FREE = 3 // as many of their own as a free member keeps; the API checks it too
    }
}

// POST and PUT /routines. clientId: for one being made, which the server makes once, however many times it's sent
@Serializable
data class NewRoutine(val name: String, val exercises: List<Item>, val clientId: String? = null) {
    @Serializable
    data class Item(
        val exerciseId: Int, val sets: Int, val reps: Int? = null, val weightKg: Double? = null, val rir: Int? = null, val supersetWithNext: Boolean = false,
    )
}

@Serializable
data class PastWorkout(val id: Int, val name: String, val date: String, val durationSec: Int? = null, val sets: Int)

// GET /workouts/{id}
@Serializable
data class WorkoutDetail(
    val id: Int, val name: String, val date: String, val notes: String? = null, val durationSec: Int? = null, val sets: Int, val exercises: List<Exercise>,
) {
    @Serializable
    data class Exercise(
        val exerciseId: Int, val name: String, val equipment: String? = null, val supersetWithNext: Boolean, val notes: String? = null, val sets: List<SentSet>,
    )

    // Weight times reps over every working set, with the body weight on a bodyweight one
    val volumeKg get() = exercises.flatMap { it.sets }.filter { it.type != SetType.Warmup }.sumOf { (it.weightKg + (it.bodyWeightKg ?: 0.0)) * it.reps }

    // A routine of its exercises, aiming for the numbers of each one's first working set
    val asRoutine get() = NewRoutine(name, exercises.map { e ->
        val working = e.sets.filter { it.type != SetType.Warmup && it.side != "R" }
        val first = working.firstOrNull()
        NewRoutine.Item(e.exerciseId, working.size.coerceIn(1, 20), first?.reps, first?.weightKg, first?.rir, e.supersetWithNext)
    })
}

// mine: the member's own. howTo: has steps to read, with Plus
@Serializable
data class LibraryExercise(
    val id: Int, val name: String, val equipment: String? = null, val primaryMuscles: List<String>, val secondaryMuscles: List<String>,
    val mine: Boolean = false, val howTo: Boolean = false,
)

// POST and PUT /me/exercises
@Serializable
data class NewExercise(val name: String, val equipment: String?, val primaryMuscles: List<String>, val secondaryMuscles: List<String>)

// GET /me/muscles
@Serializable
data class MuscleSets(val muscle: String, val sets: Double)

// A PT asking to coach the member
@Serializable
data class Invite(val id: Int, val name: String)

@Serializable
private data class Coach(val invites: List<Invite>)

@Serializable
private data class HowTo(val steps: List<String>)

// A finished workout that hasn't reached the server. draft: as the screen had it, to open again and fix.
// refused: the server won't take it, and `why`
@Serializable
data class Waiting(val workout: SentWorkout, val draft: Draft, override val refused: Boolean = false, val why: String? = null) : Queued<Waiting> {
    override val body get() = json.encodeToString(workout)
    override val clientId get() = workout.clientId
    override fun refused(why: String?) = copy(refused = true, why = why)
}

// One member's workouts: the one in progress, the finished ones still to send, and the lists to start
// from. All kept on the phone under the member's id, so on a shared phone nobody sends another's.
// call: method, path, body and timeout to the API's answer, logged in as this member. text: the app's own words
class Workouts(
    private val scope: CoroutineScope,
    private val kept: Kept,
    private val userId: String,
    private val settings: Settings?,
    private val text: (Int, Array<out Any>) -> String,
    private val call: suspend (String, String, String?, Int) -> String,
) {
    var draft by mutableStateOf(kept.read<Draft>("draft-$userId"))
        private set
    var editing by mutableStateOf<Draft?>(null) // a saved one open for changes. Never kept, so it can't replace the one in progress
        private set
    var editedFrom = TabName.Home // where it was opened, to go back to
        private set
    var routines by mutableStateOf(kept.read<List<Routine>>("routines-$userId"))
        private set
    var history by mutableStateOf(kept.read<List<PastWorkout>>("history-$userId")) // newest first, a page of 200 at a time
        private set
    var hasMore by mutableStateOf(false) // there may be older ones
        private set
    private var trained by mutableStateOf(kept.read<List<String>>("days-$userId"))
    var fillsToday by mutableStateOf(false) // the first of today was just finished, which Home is yet to show
    var muscles by mutableStateOf(kept.read<List<MuscleSets>>("muscles-$userId")) // the last 7 days
        private set
    var invites by mutableStateOf<List<Invite>?>(null)
        private set
    var library by mutableStateOf(emptyList<LibraryExercise>())
        private set
    var phoneFull by mutableStateOf(false)
        private set
    private val details = mutableMapOf<Int, WorkoutDetail>()
    var onRest: (Long?) -> Unit = {} // one began, changed or ended: when it's over

    val sync = DraftSync(scope, kept, userId, this, ::say, call)

    private val outbox = Outbox(scope, kept.read<List<Waiting>>("outbox-$userId").orEmpty(), { kept.write("outbox-$userId", it) }, "/workouts", call) {
        scope.launch { reload() }
        sync.fetch()
    }

    private val unit get() = settings?.unit ?: WeightUnit.kg
    private fun say(id: Int, vararg args: Any) = text(id, args)
    private suspend inline fun <reified T> get(path: String, timeout: Int = 20_000): T = readAnswer(call("GET", path, null, timeout))

    // For something the page works without
    private suspend inline fun <reified T> maybe(path: String, timeout: Int = 20_000): T? = try {
        get<T>(path, timeout)
    } catch (_: ApiError) {
        null
    }

    // The lists. Each keeps what it had when there's no signal

    // Every day with a workout, not only the loaded ones
    val days get() = trained?.map(LocalDate::parse)?.toSet()

    suspend fun loadLists(): Unit = coroutineScope {
        val unsent = outbox.waiting.map { "${dayOf(it.workout.date)}" } // the server may answer without them
        val started = async { maybe<List<String>>("/me/workout-days") }
        val worked = async { maybe<List<MuscleSets>>("/me/muscles?days=7") }
        val routinesNow = async { get<List<Routine>>("/routines") }
        val page = get<List<PastWorkout>>("/workouts")
        routines = routinesNow.await()
        // Older pages already on screen stay, unless one of the newest changed
        val had = history.orEmpty()
        if (had.size <= page.size || had.take(page.size) != page) {
            history = page
            hasMore = page.size == 200
        }
        details.clear() // changed on another device, maybe
        started.await()?.let { all -> trained = (all.map { "${dayOf(it)}" } + unsent).distinct() }
        worked.await()?.let { muscles = it }
        kept.write("routines-$userId", routines)
        kept.write("history-$userId", page)
        kept.write("days-$userId", trained)
        kept.write("muscles-$userId", muscles)
        Unit
    }

    // After something was saved, so a list that won't load is no failure
    suspend fun reload() = try {
        loadLists()
    } catch (_: ApiError) {
    }

    suspend fun loadOlder() {
        val page = get<List<PastWorkout>>("/workouts?offset=${history.orEmpty().size}")
        // One saved meanwhile shifts the pages, which would repeat one
        history = (history.orEmpty() + page).distinctBy { it.id }
        hasMore = page.size == 200
    }

    suspend fun loadLibrary() {
        if (library.isEmpty()) library = withContext(Dispatchers.IO) { kept.read<List<LibraryExercise>>("library-$userId") }.orEmpty()
        try {
            val text = call("GET", "/exercises", null, if (library.isEmpty()) 20_000 else 4_000)
            library = withContext(Dispatchers.IO) {
                readAnswer<List<LibraryExercise>>(text).also { kept.write("library-$userId", it) }
            }
        } catch (e: ApiError) {
            if (library.isEmpty()) throw e
        }
    }

    // The member's own exercise. id null: a new one
    suspend fun saveMine(exercise: NewExercise, id: Int?) {
        val body = json.encodeToString(exercise)
        val _ = if (id == null) call("POST", "/me/exercises", body, 20_000) else call("PUT", "/me/exercises/$id", body, 20_000)
        loadLibrary()
    }

    suspend fun deleteMine(id: Int) {
        val _ = call("DELETE", "/me/exercises/$id", null, 20_000)
        library = library.filter { it.id != id }
        kept.write("library-$userId", library)
        reload() // it's out of any routine it was in
    }

    suspend fun recentExercises(): List<Int> = maybe<List<Int>>("/me/exercises/recent").orEmpty()

    suspend fun steps(exerciseId: Int): List<String> = get<HowTo>("/exercises/$exerciseId/how-to").steps

    suspend fun loadInvites() {
        maybe<Coach>("/me/coach")?.let { invites = it.invites }
    }

    suspend fun answer(invite: Invite, accept: Boolean) {
        val _ = call("POST", "/me/coach/${invite.id}/${if (accept) "accept" else "decline"}", "{}", 20_000)
        loadInvites()
    }

    // Routines

    // id null: a new one
    suspend fun saveRoutine(routine: NewRoutine, id: Int? = null) {
        val body = json.encodeToString(routine)
        val _ = if (id == null) call("POST", "/routines", body, 20_000) else call("PUT", "/routines/$id", body, 20_000)
        reload()
    }

    suspend fun deleteRoutine(id: Int) {
        val _ = call("DELETE", "/routines/$id", null, 20_000)
        routines = routines?.filter { it.id != id }
        kept.write("routines-$userId", routines)
    }

    // How many more routines they may keep. A PT's come on top of a free member's own
    fun routinesLeft(plus: Boolean) = if (plus) Int.MAX_VALUE else maxOf(0, Routine.FREE - routines.orEmpty().count { !it.fromPt })

    // A finished workout

    suspend fun detail(id: Int): WorkoutDetail = details[id] ?: get<WorkoutDetail>("/workouts/$id").also { details[id] = it }

    suspend fun delete(id: Int) {
        val _ = call("DELETE", "/workouts/$id", null, 20_000)
        history = history?.filter { it.id != id }
        reload()
    }

    fun edit(workout: WorkoutDetail, from: TabName) {
        editing = Draft.editing(workout, unit)
        editedFrom = from
    }

    fun stopEditing() {
        editing = null
    }

    // Straight to the server, not the queue: it changes a saved workout, so it needs signal
    suspend fun saveEdit() {
        val now = editing ?: return
        val _ = call("PUT", "/workouts/${now.editingId}", json.encodeToString(now.toSend(say(R.string.workout))), 20_000)
        details.remove(now.editingId)
        editing = null
        reload()
    }

    // The workout on screen: the one in progress, or a saved one being changed

    val current get() = editing ?: draft

    // "Tuesday workout", so the history isn't a list of the same name
    private fun named(at: Long) = say(R.string.named_workout, dayOf(at).dayOfWeek.getDisplayName(TextStyle.FULL, Words.locale))

    fun start() = begin(Draft(name = named(System.currentTimeMillis()), unit = unit))
    fun logPast() = begin(Draft.newPast(unit, named = ::named))

    // Laid out with last time's sets, which are left blank when there's no signal
    suspend fun start(routine: Routine) = begin(routine.name, routine.exercises.map { e ->
        WorkExercise(
            exerciseId = e.exerciseId, name = e.name, equipment = e.equipment, targetReps = e.reps, targetKg = e.weightKg, targetRir = e.rir,
            withNext = e.supersetWithNext, sets = List(maxOf(1, e.sets)) { WorkSet() },
        )
    })

    // The same exercises with the same sets, warm-ups and sides too
    suspend fun repeat(workout: WorkoutDetail) = begin(workout.name, workout.exercises.map { e ->
        WorkExercise(
            exerciseId = e.exerciseId, name = e.name, equipment = e.equipment, unilateral = e.sets.any { it.side != null },
            withNext = e.supersetWithNext, sets = e.sets.map { WorkSet(side = it.side, type = it.type) },
        )
    })

    private suspend fun begin(name: String, exercises: List<WorkExercise>) {
        val found = coroutineScope { exercises.map { async { bests(it.exerciseId, it.targetReps) } }.awaitAll() }
        begin(Draft(name = name, unit = unit, exercises = exercises.zip(found, WorkExercise::with)))
    }

    private fun begin(new: Draft) {
        if (draft != null) return
        save(new)
        scope.launch { findBodyWeight() }
    }

    // Every change to it goes through here, and onto the phone's storage. Not once it's finished: a box still being
    // typed in reports its text one last time
    fun change(edit: (Draft) -> Draft) {
        editing?.let { editing = edit(it) } ?: draft?.let { save(edit(it)) }
    }

    // A past one's date, and the name and body weight that follow it
    fun moveTo(at: Long) {
        change { it.happened(at, named = ::named) }
        scope.launch { findBodyWeight() }
    }

    private fun show(next: Draft?) {
        if (next?.rest != draft?.rest) onRest(next?.rest?.ends)
        draft = next
    }

    private fun save(next: Draft) {
        show(next)
        phoneFull = !kept.write("draft-$userId", next)
        sync.changed()
    }

    // Changed or ended by what another device did
    fun replaceDraft(next: Draft?) {
        if (next == null) kept.remove("draft-$userId") else phoneFull = !kept.write("draft-$userId", next)
        show(next)
    }

    // On screen at once; last time's sets come after it, as weak signal can hold them up
    fun add(exercise: LibraryExercise): String {
        val new = WorkExercise(exerciseId = exercise.id, name = exercise.name, equipment = exercise.equipment)
        change { it.copy(exercises = it.exercises + new) }
        fillIn(new)
        return new.id
    }

    // It's a new one with an id of its own: the old one's sets ticked on another device meanwhile stay with it
    fun swap(id: String, exercise: LibraryExercise): String? {
        val new = current?.exercises?.find { it.id == id }?.takeIf { !it.isStarted }?.swappedFor(exercise) ?: return null
        change { it.withExercise(id) { new } }
        fillIn(new)
        return new.id
    }

    private fun fillIn(new: WorkExercise) {
        scope.launch {
            val found = bests(new.exerciseId, null).let { if (current?.past == true) it.copy(next = null) else it } // advice for today
            change { draft -> draft.withExercise(new.id) { it.fillIn(found, new.sets.size) } }
            findBodyWeight()
        }
    }

    // The first lift of the routine up next, by its exercise and reps: Home goes on showing the weight it had
    val lifts = mutableStateMapOf<String, Bests>()

    suspend fun findLift(key: String, first: Routine.Item) {
        val found = bests(first.exerciseId, first.reps)
        if (key !in lifts || found.previous.isNotEmpty()) lifts[key] = found // no signal: keep what's on screen
    }

    suspend fun bests(id: Int, reps: Int?): Bests = maybe("/exercises/$id/best" + if (reps == null) "" else "?reps=$reps", 4_000) ?: Bests()

    // A bodyweight exercise counts the member's latest weigh-in by the workout's own day
    private suspend fun findBodyWeight() {
        val now = current ?: return
        if (now.bodyKg != null || now.exercises.none { it.isBodyweight }) return
        val weights = maybe<List<WeighIn>>("/me/weights") ?: return
        change { if (it.clientId == now.clientId && it.bodyKg == null) it.copy(bodyKg = weights.lastOrNull { w -> w.date <= "${dayOf(it.startedAt)}" }?.kg) else it }
    }

    // Typed in on an exercise: today's weigh-in, unless the workout was another day
    suspend fun saveBodyWeight(kg: Double) {
        if (current?.past == false) {
            val _ = call("PUT", "/me/weights", json.encodeToString(WeighIn("${LocalDate.now()}", kg)), 20_000)
        }
        change { it.copy(bodyKg = kg) }
    }

    fun discard() {
        val gone = draft ?: return
        replaceDraft(null)
        sync.discarded(gone.clientId)
    }

    // Sending finished ones

    // Into the queue before the draft goes, so it's never only in memory. False when the phone is full
    fun finish(): Boolean {
        val done = draft ?: return false
        if (!queue(done)) return false
        val day = dayOf(done.startedAt)
        fillsToday = day == LocalDate.now() && days?.contains(day) == false
        trained = trained?.plus("$day")?.distinct()
        kept.write("days-$userId", trained)
        replaceDraft(null)
        sync.ended()
        return true
    }

    // Saves `done`, whether or not it's the one in progress
    fun queue(done: Draft): Boolean {
        phoneFull = !outbox.add(Waiting(done.toSend(say(R.string.workout)), done))
        send()
        return !phoneFull
    }

    val waiting get() = outbox.items
    val refused get() = outbox.refused
    val stillToSend get() = outbox.waiting.size

    // Or training now, or finished with no signal
    val trainedToday get() = LocalDate.now().let { today ->
        days.orEmpty().contains(today) || draft?.let { dayOf(it.startedAt) == today } == true || waiting.any { dayOf(it.workout.date) == today }
    }

    // Back on the workout screen, to fix what the server refused
    fun reopen(item: Waiting) {
        if (draft != null) return
        save(item.draft.asPast())
        drop(item)
    }

    fun drop(item: Waiting) {
        outbox.drop(item)
        sync.forget(item.clientId)
    }

    fun send() = outbox.send()

    fun launch(onError: (ApiError) -> Unit, work: suspend () -> Unit) {
        scope.launch {
            try {
                work()
            } catch (e: ApiError) {
                onError(e)
            }
        }
    }
}

// On this phone, as on the website
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    // One that the screens showing it follow as it changes
    private inner class Followed<T : Any>(private val key: String, usual: T) {
        @Suppress("UNCHECKED_CAST")
        private var now by mutableStateOf(prefs.all[key] as T? ?: usual)
        operator fun getValue(owner: Any?, of: KProperty<*>) = now
        operator fun setValue(owner: Any?, of: KProperty<*>, value: T) {
            now = value
            prefs.edit {
                when (value) {
                    is Boolean -> putBoolean(key, value)
                    is Int -> putInt(key, value)
                    else -> putString(key, "$value")
                }
            }
        }
    }

    var look by Followed("theme", "") // "dark" or "light" once they pick one: until then, the phone's
    var language by Followed("language", "") // "de" once they pick one: until then, the phone's
    var showsWorkout by Followed("show-workout", true) // the tabs
    var showsCalories by Followed("show-calories", true)
    var isKnown by Followed("has-account", false) // someone has had an account here, so the app opens on Log in
    var weighInEvery by Followed("weigh-in-every", 1) // days

    // Alerts.kt. The times are minutes after midnight, and start as the website's do
    var remindsTrain by Followed("remind-train", false)
    var trainDays by Followed("remind-days", "135")
    var trainAt by Followed("remind-train-at", 18 * 60)
    var remindsWeigh by Followed("remind-weigh", false)
    var weighAt by Followed("remind-weigh-at", 7 * 60)
    var tellsRest by Followed("rest-alert", false)
    var isLoggedIn by Followed("logged-in", false)
    var trainedOn by Followed("trained-on", "") // the last day known, for the reminders
    var weighedOn by Followed("weighed-on", "")
    var nextRoutine by Followed("next-routine", "")

    var unit: WeightUnit
        get() = if (prefs.getString("unit", null) == "lb") WeightUnit.lb else WeightUnit.kg
        set(value) = prefs.edit { putString("unit", value.name) }

    // Between sets, in seconds
    var rest: Int
        get() = prefs.getInt("rest", 90)
        set(value) = prefs.edit { putInt("rest", value) }

    // To drink each day, in ml
    var water: Int
        get() = prefs.getInt("water", 2000)
        set(value) = prefs.edit { putInt("water", value) }

    var showsRir: Boolean
        get() = prefs.getBoolean("show-rir", false)
        set(value) = prefs.edit { putBoolean("show-rir", value) }

    // On Calories and in Add food, and the ready-made ones among them
    var showsRecipes: Boolean
        get() = prefs.getBoolean("show-recipes", false)
        set(value) = prefs.edit { putBoolean("show-recipes", value) }
    var showsReadyRecipes: Boolean
        get() = prefs.getBoolean("show-ready-recipes", true)
        set(value) = prefs.edit { putBoolean("show-ready-recipes", value) }

    // The year whose picture this phone last offered, so its place is held while it loads
    var yearRow: Int
        get() = prefs.getInt("year-row", 0)
        set(value) = prefs.edit { putInt("year-row", value) }

    // The bar last used, and the biggest plate it was told to load
    fun bar(unit: WeightUnit): Double = prefs.getFloat("bar-$unit", unit.bars[0].toFloat()).toDouble()
    fun setBar(weight: Double, unit: WeightUnit) = prefs.edit { putFloat("bar-$unit", weight.toFloat()) }
    fun topPlate(unit: WeightUnit): Double = prefs.getFloat("top-plate-$unit", unit.plates[0].toFloat()).toDouble()
    fun setTopPlate(weight: Double, unit: WeightUnit) = prefs.edit { putFloat("top-plate-$unit", weight.toFloat()) }

    // The plates for `weight` on the bar and up to the biggest plate last used. chosen: the ones put on by hand,
    // while they still make it
    fun plates(weight: Double, unit: WeightUnit, chosen: List<Double>?): List<Double> {
        val bar = bar(unit)
        if (chosen != null && loaded(chosen, bar) == weight) return chosen
        return platesEachSide(weight, bar, unit.plates.filter { it <= topPlate(unit) })
    }

    // The first visit's questions were answered, or put off
    fun sawFirstDay(userId: String) = prefs.getBoolean("first-day-$userId", false)
    fun setSawFirstDay(userId: String) = prefs.edit { putBoolean("first-day-$userId", true) }
    fun forget(userId: String) = prefs.edit { remove("first-day-$userId") }

    // An exercise's own rest; 0 = the usual one
    fun ownRest(exerciseId: Int): Int = prefs.getInt("rest-$exerciseId", 0)
    fun setOwnRest(exerciseId: Int, seconds: Int) = prefs.edit { putInt("rest-$exerciseId", seconds) }

    companion object {
        val restChoices = listOf(30, 45, 60, 90, 120, 180, 240, 300)
        val waterChoices = listOf(1500, 2000, 2500, 3000, 3500, 4000) // ml a day
    }
}
