package com.jetthomas.repnetic

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable

// A PT's client, or an invite still waiting. `id` is the link between the two, never the client's own
@Serializable
data class Client(
    val id: Int, val email: String, val status: String, val since: String,
    val name: String? = null, // null for an invite, so the list never says who has an account
) {
    val isActive get() = status == "active"
}

// GET /me/coach: a member's PT, the ones they had and left messages with
@Serializable
data class MyCoach(val past: List<Pt>, val active: Pt? = null) {
    @Serializable
    data class Last(val mine: Boolean, val text: String, val sentAt: String)

    @Serializable
    data class Pt(val id: Int, val name: String, val since: String? = null, val endedAt: String? = null, val last: Last? = null)
}

fun firstName(name: String) = name.substringBefore(' ')

@Serializable
data class ChatMessage(
    val id: Int, val mine: Boolean, val text: String, // "": deleted
    val sentAt: String, val edited: Boolean, val readAt: String? = null, val sendId: String? = null,
)

// Messages, oldest first. The rules are the website's (messages.js). more: there are older ones
@Serializable
data class ChatPage(val messages: List<ChatMessage>, val more: Boolean, val ended: Boolean) {
    // A fresh last page put onto the ones here. Older pages already opened stay, and so does one just sent that the
    // fresh page, asked for a moment before, doesn't have yet
    fun adding(page: ChatPage): ChatPage {
        if (messages.isEmpty()) return page
        val first = page.messages.firstOrNull()?.id ?: return this
        // More than a page came in since (the phone was away): the ones between aren't here, so start again
        if (page.more && first > messages.last().id) return page
        val older = messages.filter { it.id < first }
        val newer = messages.filter { it.id > page.messages.last().id }
        return ChatPage(older + page.messages + newer, if (older.isEmpty()) page.more else more, page.ended)
    }

    // One put in, or changed, in its place
    fun putting(message: ChatMessage) = copy(messages = (messages.filter { it.id != message.id } + message).sortedBy { it.id })
}

typealias Call = suspend (method: String, path: String, body: String?, timeout: Int) -> String

private suspend inline fun <reified T> Call.get(path: String, timeout: Int = 20_000): T = readAnswer(this("GET", path, null, timeout))
private suspend fun Call.send(method: String, path: String, vararg body: Pair<String, String>) = this(method, path, json.encodeToString(body.toMap()), 20_000)

// One chat: what's been said, what's half typed and what didn't send. Kept until log out, so closing it loses nothing
class Chat(private val id: Int, private val scope: CoroutineScope, private val call: Call) {
    data class Unsent(val id: String, val text: String, val error: ApiError? = null) // none while it's on its way

    var page by mutableStateOf<ChatPage?>(null)
        private set
    var gone by mutableStateOf(false) // the coaching ended, and this is the PT
        private set
    var error by mutableStateOf<ApiError?>(null)
        private set
    private var unsent by mutableStateOf(emptyList<Unsent>())
    var text by mutableStateOf("")
    private val order = Mutex()

    val messages get() = page?.messages.orEmpty()

    // One whose answer was lost may have arrived: then it's in the chat, and isn't shown twice
    val waiting get() = unsent.filter { u -> messages.none { it.sendId == u.id } }

    // read: their messages have been on screen
    suspend fun look(read: () -> Unit) {
        try {
            val now = call.get<ChatPage>("/chats/$id/messages")
            page = page?.adding(now) ?: now
            error = null
            val last = now.messages.lastOrNull { !it.mine && it.readAt == null } ?: return
            // If this fails, the next look finds them unread again and says so again
            if (!fails { val _ = call("PUT", "/chats/$id/read", json.encodeToString(mapOf("upTo" to last.id)), 20_000) }) read()
        } catch (e: ApiError) {
            if (e.status == 404) gone = true else error = e
        }
    }

    suspend fun loadOlder() {
        val first = messages.firstOrNull()?.id ?: return
        val older = call.get<ChatPage>("/chats/$id/messages?before=$first")
        page = page?.let { it.copy(messages = older.messages + it.messages, more = older.more) }
    }

    fun send(text: String) {
        val new = Unsent(newId(), text)
        unsent = unsent + new
        deliver(new)
    }

    // One after the other, or two sent quickly could arrive the wrong way round
    fun deliver(message: Unsent) {
        fun mark(error: ApiError?) {
            unsent = unsent.map { if (it.id == message.id) it.copy(error = error) else it }
        }
        mark(null)
        scope.launch {
            order.withLock {
                try {
                    val sent = readAnswer<ChatMessage>(call.send("POST", "/chats/$id/messages", "text" to message.text, "sendId" to message.id))
                    page = (page ?: ChatPage(emptyList(), more = false, ended = false)).putting(sent)
                    drop(message)
                } catch (e: ApiError) {
                    mark(e)
                }
            }
        }
    }

    fun drop(message: Unsent) {
        unsent = unsent.filter { it.id != message.id }
    }

    suspend fun edit(message: Int, text: String) {
        page = page?.putting(readAnswer(call.send("PUT", "/chats/$id/messages/$message", "text" to text)))
    }

    suspend fun delete(message: Int) {
        page = page?.putting(readAnswer(call.send("DELETE", "/chats/$id/messages/$message")))
    }

    suspend fun report(why: String) {
        val _ = call.send("POST", "/chats/$id/report", "why" to why)
    }
}

// A PT's clients, a member's PT, and the messages between them. coached: keeps the account up to date, so the tabs are
class Coaching(private val scope: CoroutineScope, private val call: Call, private val coached: (hasPt: Boolean, pastPt: Boolean?) -> Unit) {
    @Serializable
    private data class Unread(val id: Int, val coach: Boolean, val count: Int) // coach: this member is the PT

    @Serializable
    private data class News(val seen: Long)

    var clients by mutableStateOf<List<Client>?>(null)
        private set
    var mine by mutableStateOf<MyCoach?>(null)
        private set
    var news by mutableIntStateOf(0) // goes up as something happens in a chat: what's on screen looks again
        private set
    private var unread by mutableStateOf(emptyList<Unread>())
    private val chats = mutableMapOf<Int, Chat>()
    private val files = mutableMapOf<Int, ClientFile>()

    fun unreadIn(id: Int) = unread.find { it.id == id }?.count ?: 0
    fun unread(asPt: Boolean) = unread.filter { it.coach == asPt }.sumOf { it.count }
    fun hasRead(id: Int) {
        unread = unread.filter { it.id != id }
    }

    fun chat(id: Int) = chats.getOrPut(id) { Chat(id, scope, call) }
    fun file(id: Int) = files.getOrPut(id) { ClientFile(id, call) }

    fun launch(onError: (ApiError) -> Unit, work: suspend () -> Unit) {
        scope.launch {
            try {
                work()
            } catch (e: ApiError) {
                onError(e)
            }
        }
    }

    // While the app is on screen, one question stays open with the API, which answers as something happens in a chat.
    // It only knows of news from its own process, so this looks after a quiet or failed one too
    suspend fun listen() {
        var seen = 0L
        while (true) {
            val failed = fails { seen = call.get<News>("/chats/wait?seen=$seen", 40_000).seen }
            news++
            val _ = fails { unread = call.get("/chats/unread") }
            // A second at least, so a burst of messages is a few looks, not one each
            delay(if (failed) 10_000 else 1_000)
        }
    }

    // A PT's

    suspend fun loadClients() {
        clients = call.get("/coach/clients")
    }

    suspend fun invite(email: String) {
        val _ = call.send("POST", "/coach/clients", "email" to email)
        val _ = fails(::loadClients) // sent, so a list that won't load is no failure
    }

    // Or cancels an invite
    suspend fun end(client: Client) {
        val _ = call.send("POST", "/coach/clients/${client.id}/end")
        clients = clients?.filter { it.id != client.id }
        val _ = fails(::loadClients)
    }

    // A member's

    // An invite was accepted
    fun joined() = coached(true, null)

    suspend fun loadMine() {
        mine = call.get("/me/coach")
        keepAccount()
    }

    suspend fun endMine(pt: MyCoach.Pt) {
        val _ = call.send("POST", "/me/coach/${pt.id}/end")
        mine = mine?.let { MyCoach(if (pt.last == null) it.past else listOf(pt.copy(endedAt = "${Instant.now()}")) + it.past) }
        keepAccount()
    }

    suspend fun deleteChat(pt: MyCoach.Pt) {
        val _ = call.send("DELETE", "/chats/${pt.id}")
        mine = mine?.let { it.copy(past = it.past.filter { had -> had.id != pt.id }) }
        chats.remove(pt.id)
        keepAccount()
    }

    private fun keepAccount() {
        mine?.let { coached(it.active != null, it.past.isNotEmpty()) }
    }
}

// What a PT sees of one client, and changes. Kept until log out, so a page opened again shows at once
class ClientFile(private val id: Int, private val call: Call) {
    var gone by mutableStateOf(false) // they ended coaching, or closed their account
        private set
    var workouts by mutableStateOf<List<PastWorkout>?>(null) // newest first, a page of 200 at a time
        private set
    var hasMore by mutableStateOf(false)
        private set
    var foods by mutableStateOf(emptyMap<String, List<FoodEntry>>()) // by day
        private set
    var weights by mutableStateOf<List<WeighIn>?>(null)
        private set
    var routines by mutableStateOf<List<Routine>?>(null)
        private set
    var targets by mutableStateOf<Profile?>(null) // null: they've set none, once it's known
        private set
    var knowsTargets by mutableStateOf(false)
        private set

    // Every call goes through here: once it's over, each of them answers the same 410
    private val ask: Call = { method, part, body, timeout ->
        try {
            call(method, "/coach/clients/$id$part", body, timeout)
        } catch (e: ApiError) {
            if (e.status == 410) gone = true
            throw e
        }
    }

    suspend fun loadWorkouts() {
        workouts = ask.get<List<PastWorkout>>("/workouts").also { hasMore = it.size == 200 }
    }

    suspend fun loadOlder() {
        val page = ask.get<List<PastWorkout>>("/workouts?offset=${workouts.orEmpty().size}")
        // One saved meanwhile shifts the pages, which would repeat one
        workouts = (workouts.orEmpty() + page).distinctBy { it.id }
        hasMore = page.size == 200
    }

    suspend fun workout(id: Int): WorkoutDetail = ask.get("/workouts/$id")

    suspend fun loadFood(day: String) {
        val now = ask.get<List<FoodEntry>>("/food?date=$day")
        foods = foods + (day to now)
    }

    suspend fun loadWeights() {
        weights = ask.get("/weights")
    }

    suspend fun loadRoutines() {
        routines = ask.get("/routines")
    }

    suspend fun loadTargets() {
        targets = ask.get("/targets")
        knowsTargets = true
    }

    // The food of a day, and the target it counts towards
    suspend fun loadDay(day: String) = coroutineScope {
        val food = async { loadFood(day) }
        loadTargets()
        food.await()
    }

    // id null: a new one
    suspend fun save(routine: NewRoutine, id: Int?) {
        val body = json.encodeToString(routine)
        val _ = if (id == null) ask("POST", "/routines", body, 20_000) else ask("PUT", "/routines/$id", body, 20_000)
        val _ = fails(::loadRoutines) // saved, so a list that won't load is no failure
    }

    suspend fun deleteRoutine(id: Int) {
        val _ = ask("DELETE", "/routines/$id", null, 20_000)
        routines = routines?.filter { it.id != id }
    }

    suspend fun save(now: Profile) {
        val _ = ask("PUT", "/targets", json.encodeToString(now), 20_000)
        targets = now
    }
}
