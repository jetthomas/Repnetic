package com.jetthomas.repnetic

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// Something saved on this phone that hasn't reached the server
interface Queued<T> {
    val body: String // as the API takes it
    val clientId: String // the server stores each once, however many times it's sent
    val refused: Boolean
    fun refused(why: String?): T // the server won't take it
}

// One member's queue, sent oldest first and kept on the phone. write: false when the phone is full.
// call: as Workouts'
class Outbox<T : Queued<T>>(
    private val scope: CoroutineScope,
    kept: List<T>,
    private val write: (List<T>) -> Boolean,
    private val path: String,
    private val call: suspend (String, String, String?, Int) -> String,
    private val onSent: (T) -> Unit = {},
    private val onEmptied: suspend () -> Unit, // once a round that sent something is over
) {
    var items by mutableStateOf(kept)
        private set
    var isStuck by mutableStateOf(false) // the last try got no answer
        private set

    private var sending = false
    private var again = false // asked to send while already sending
    private var retry: Job? = null

    val refused get() = items.firstOrNull { it.refused }
    val waiting get() = items.filter { !it.refused }

    // False when the phone is full
    fun add(item: T): Boolean {
        if (!write(items + item)) return false
        items = items + item
        return true
    }

    fun drop(item: T) = keep(items.filter { it.clientId != item.clientId })

    // Safe to call as often as you like
    fun send() {
        if (sending) {
            again = true
            return
        }
        sending = true
        scope.launch {
            var sent = false
            do {
                again = false
                sent = sendWaiting() || sent
            } while (again)
            sending = false
            if (sent) onEmptied()
        }
    }

    private suspend fun sendWaiting(): Boolean {
        var sent = false
        for (item in waiting) {
            try {
                val _ = call("POST", path, item.body, 20_000)
                isStuck = false
                onSent(item)
                drop(item)
                sent = true
            } catch (e: ApiError) {
                if (e.status !in 400..499 || e.status == 401 || e.status == 429) {
                    // No signal, a busy server or an old login can heal, so all of it waits for the next try
                    if (e.status != 401) sendLater()
                    return sent
                }
                // The server will never take it: kept until the member says what to do with it
                keep(items.map { if (it.clientId == item.clientId) it.refused(e.message) else it })
            }
        }
        return sent
    }

    private fun sendLater() {
        isStuck = true
        retry?.cancel()
        retry = scope.launch {
            delay(30_000)
            send()
        }
    }

    private fun keep(now: List<T>) {
        items = now
        val _ = write(now)
    }
}
