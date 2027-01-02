package com.jetthomas.repnetic

import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException

// The workout in progress on the member's other devices, the website's too (gym-web/src/draftSync.js). This
// phone's own copy is what the app runs on, so all of this can fail and nothing stops working. Each change goes
// to the server a moment later; coming back to the app fetches what another device did meanwhile

val Draft.asText get() = json.encodeToString(this)

// null: one it can't be read from
fun draftOf(text: String): Draft? = try {
    json.decodeFromString<Draft>(text)
} catch (_: SerializationException) {
    null
}

// A tick is known by its time, so it's still the same one after a set above it is removed
private fun Draft?.times() = this?.sets.orEmpty().filter { it.done }.mapNotNull { it.doneAt }.toSet()

// The sets ticked since `base`
fun Draft.ticks(base: Draft?): List<WorkSet> = base.times().let { old -> sets.filter { it.done && it.doneAt !in old } }

// Both devices changed the same workout: this one's copy, plus the sets ticked on the other since `base`
// (null: not known). A set ticked on both was the same set, so this one's stays
fun Draft.merged(theirs: Draft, base: Draft?): Draft {
    val known = base.times() + times()
    fun fresh(s: WorkSet) = s.done && s.doneAt !in known
    return theirs.exercises.filter { it.sets.any(::fresh) }.fold(this) { mine, e ->
        if (mine.exercises.none { it.id == e.id }) mine.copy(exercises = mine.exercises + e) else mine.withExercise(e.id) { ours ->
            val sets = ours.sets.toMutableList()
            e.sets.forEachIndexed { j, s ->
                if (fresh(s)) {
                    if (j >= ours.sets.size) sets += s else if (!ours.sets[j].done) sets[j] = s
                }
            }
            ours.copy(sets = sets)
        }
    }
}

// What to do with the server's answer. base: this phone's workout as last agreed, null if the server never
// had it. ended: this phone's own was finished or discarded on another device
enum class Answer { Nothing, Take, Same, Late, End, Send, Replace, Two }

fun decide(mine: Draft?, base: Draft?, theirs: Draft?, ended: Boolean): Answer = when {
    mine == null -> if (theirs == null) Answer.Nothing else Answer.Take
    theirs?.clientId == mine.clientId -> Answer.Same
    // Another one in its place on the server means it ended there too
    ended || base != null && theirs != null -> if (mine.ticks(base).isEmpty()) Answer.End else Answer.Late
    theirs == null -> Answer.Send
    mine.sets.none { it.done } -> Answer.Take
    else -> if (theirs.sets.any { it.done }) Answer.Two else Answer.Replace
}

class DraftSync(
    private val scope: CoroutineScope,
    private val kept: Kept,
    userId: String,
    private val workouts: Workouts,
    private val say: (Int, Array<out Any>) -> String,
    private val call: suspend (String, String, String?, Int) -> String,
) {
    // GET /me/draft
    @Serializable
    private data class Found(val finished: Boolean, val discarded: Boolean, val draft: Theirs? = null)
    @Serializable
    data class Theirs(val clientId: String, val version: Int, val body: String)
    @Serializable
    private data class Saved(val version: Int)

    // What the server and this phone last agreed on. elsewhere: it was started on another device
    @Serializable
    private data class Agreed(val id: String, val version: Int, val body: String, val elsewhere: Boolean)

    // A question only the member can answer
    sealed interface Ask {
        class Two(val mine: Draft, val theirs: Draft, val found: Theirs) : Ask
        class Late(val name: String, val finished: Boolean, val sets: Int) : Ask
    }

    var isChecked by mutableStateOf(false) // the server has answered, or can't: no workout here means none anywhere
        private set
    var ask by mutableStateOf<Ask?>(null)
        private set
    var note by mutableStateOf("") // for a screen with no workout on it
        private set
    var toast by mutableStateOf("") // for the workout

    private var busy = false
    private var again = false // asked for while one was running
    private var fetchNext = false // the next run fetches first, instead of only sending
    private var unanswered = false // a question was closed: nothing is sent until they come back
    private var timer: Job? = null

    private val agreedFile = "agreed-$userId"
    private val goneFile = "gone-$userId" // workouts discarded here that the server may not know about yet
    private val gone get() = kept.read<List<String>>(goneFile).orEmpty()
    private fun agreed(id: String?) = kept.read<Agreed>(agreedFile)?.takeIf { it.id == id }

    val isFromElsewhere get() = agreed(workouts.draft?.clientId)?.elsewhere == true

    // On coming back to the app, and after an upload
    fun fetch() {
        fetchNext = true
        unanswered = false
        ask = null
        run()
    }

    // Sent once the member pauses
    fun changed() {
        note = ""
        timer?.cancel()
        timer = scope.launch {
            delay(2000)
            run()
        }
    }

    // The phone put down: a change still waiting goes now
    fun sendNow() {
        timer?.cancel()
        run()
    }

    // Thrown away here, so it mustn't come back from the server
    fun discarded(id: String) {
        ended()
        forget(id)
    }

    // The account's copy of a workout that's over on this phone
    fun forget(id: String) {
        kept.write(goneFile, gone + id)
        fetch()
    }

    fun ended() = kept.remove(agreedFile)

    // One at a time: a save and a fetch at once would each work from what the other is changing
    private fun run() {
        if (busy) {
            again = true
            return
        }
        busy = true
        scope.launch {
            try {
                do {
                    again = false
                    val fetching = fetchNext
                    fetchNext = false
                    if (fetching) fetchAndSettle() else if (ask == null && !unanswered) try { // with a question open, what to send depends on the answer
                        send()
                    } catch (e: ApiError) {
                        if (e.status != 409) throw e
                        again = true // another device got in first: see what it did
                        fetchNext = true
                    }
                } while (again)
            } catch (_: ApiError) {
                // No signal: tried again at the next change, or on coming back
            }
            busy = false
            isChecked = true
        }
    }

    private suspend fun send() {
        val draft = workouts.draft ?: return
        val was = agreed(draft.clientId)
        val text = draft.asText
        if (was?.body == text) return
        val saved = readAnswer<Saved>(call("PUT", "/me/draft", json.encodeToString(Theirs(draft.clientId, was?.version ?: 0, text)), 20_000))
        // Unless it was finished or discarded while it was on its way
        if (workouts.draft?.clientId == draft.clientId) kept.write(agreedFile, Agreed(draft.clientId, saved.version, text, was?.elsewhere == true))
    }

    private suspend fun delete(id: String) {
        val _ = call("DELETE", "/me/draft/$id", null, 20_000)
    }

    // This phone goes on with `draft`, made from the server's `found`
    private fun take(draft: Draft, found: Theirs, elsewhere: Boolean) {
        workouts.replaceDraft(draft)
        val theirs = draftOf(found.body)?.asText ?: found.body // as this phone writes it, to tell what changes here
        kept.write(agreedFile, Agreed(found.clientId, found.version, theirs, elsewhere))
    }

    private fun end(why: String) {
        workouts.replaceDraft(null)
        ended()
        note = why
        ask = null
    }

    private suspend fun fetchAndSettle() {
        val had = workouts.draft?.clientId
        var found = readAnswer<Found>(call("GET", "/me/draft?have=${had.orEmpty()}", null, 20_000))
        // Finished here and not uploaded yet: that first, and its upload asks again. One the server refused is
        // still here to open and fix, so it's not in progress any more
        val waiting = workouts.waiting.find { it.clientId == found.draft?.clientId }
        if (waiting != null && !waiting.refused) return workouts.send()
        val gone = gone
        found.draft?.let {
            if (waiting != null || it.clientId in gone) {
                delete(it.clientId)
                found = found.copy(draft = null)
            }
        }
        // Another workout started here meanwhile: ask afresh
        if (workouts.draft?.clientId != had) {
            again = true
            fetchNext = true
            return
        }
        if (gone.isNotEmpty()) kept.remove(goneFile)

        val server = found.draft
        val theirs = server?.let { draftOf(it.body) ?: return } // from a newer website: left alone
        val mine = workouts.draft
        val was = agreed(mine?.clientId)
        val base = was?.let { draftOf(it.body) }
        val answer = decide(mine, base, theirs, found.finished || found.discarded)
        if (answer != Answer.Late && answer != Answer.Two) ask = null

        when (answer) {
            Answer.Nothing -> {}
            Answer.Take -> take(theirs!!, server, elsewhere = true)
            Answer.Two -> ask = Ask.Two(mine!!, theirs!!, server)
            Answer.Late -> ask = Ask.Late(mine!!.name, found.finished, mine.ticks(base).size)
            Answer.End -> {
                val name = mine!!.name.ifEmpty { say(R.string.your_workout, emptyArray()) }
                end(say(if (found.finished) R.string.finished_elsewhere else R.string.discarded_elsewhere, arrayOf(name)))
                if (theirs != null) take(theirs, server, elsewhere = true)
            }
            Answer.Same -> {
                if (was?.version != server!!.version) {
                    val next = if (was?.body == mine!!.asText) theirs!! else mine.merged(theirs!!, base)
                    val more = next.sets.count { it.done } - mine.sets.count { it.done }
                    take(next, server, was?.elsewhere == true)
                    if (more > 0) toast = if (more == 1) say(R.string.set_added_elsewhere, emptyArray()) else say(R.string.sets_added_elsewhere, arrayOf(more))
                }
                send()
            }
            Answer.Replace, Answer.Send -> {
                if (answer == Answer.Replace) delete(theirs!!.clientId)
                ended() // the server doesn't have it: it goes as a new one
                send()
            }
        }
    }

    // The member's answers

    // Two workouts in progress: goes on with one, and the other is saved with the sets ticked in it
    fun pick(theirs: Boolean) {
        val asked = ask as? Ask.Two ?: return
        val mine = workouts.draft ?: asked.mine // as it is now, with anything done since the question came up
        val saved = if (theirs) mine else asked.theirs
        if (!workouts.queue(saved)) return
        ask = null
        if (theirs) take(asked.theirs, asked.found, elsewhere = true)
        toast = say(R.string.in_your_history, arrayOf(saved.name.ifEmpty { say(R.string.workout, emptyArray()) }))
        fetch()
    }

    // It ended on another device, with sets ticked here that weren't in it
    fun settleLate(keep: Boolean) {
        val late = ask as? Ask.Late ?: return
        val mine = workouts.draft ?: return
        if (keep) {
            val fresh = mine.ticks(agreed(mine.clientId)?.let { draftOf(it.body) }).map { it.id }
            val left = mine.copy(clientId = newId(), exercises = mine.exercises.map { e -> e.copy(sets = e.sets.filter { it.id in fresh }) })
            if (!workouts.queue(left)) return
        }
        end(if (!keep) "" else if (late.sets == 1) say(R.string.set_saved_history, emptyArray()) else say(R.string.sets_saved_history, arrayOf(late.sets)))
        fetch()
    }

    // Closed without an answer: asked again next time they come back to the app
    fun askLater() {
        ask = null
        unanswered = true
    }
}
