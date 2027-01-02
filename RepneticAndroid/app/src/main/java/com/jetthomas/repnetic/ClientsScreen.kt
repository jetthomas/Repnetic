package com.jetthomas.repnetic

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

// A PT's clients and the invites still waiting, with a box to invite someone by email
@Composable
fun ClientsScreen() {
    val coaching = LocalMember.current.coaching
    val scope = rememberCoroutineScope()
    val ending = remember { Saving(coaching::launch) }
    var chatting by remember { mutableStateOf<Client?>(null) }
    var more by remember { mutableStateOf<Client?>(null) }
    var stopping by remember { mutableStateOf<Client?>(null) }
    var failed by remember { mutableStateOf<ApiError?>(null) }
    suspend fun load() {
        failed = try {
            coaching.loadClients()
            null
        } catch (e: ApiError) {
            e.takeIf { coaching.clients == null }
        }
    }
    LaunchedEffect(Unit) { load() }

    RefreshPage(::load) {
        Heading(stringResource(R.string.clients), 32)
        InviteForm()
        Column(Modifier.panel().padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 8.dp), Arrangement.spacedBy(12.dp)) {
            Heading(stringResource(R.string.your_clients), 22)
            failed?.let { LoadFailed(it.text(), ::load) }
            ending.error?.let { WrongText(it.text(), 14) }
            val clients = coaching.clients
            if (clients == null) {
                val loading = stringResource(R.string.loading)
                if (failed == null) Box(Modifier.padding(bottom = 12.dp).clearAndSetSemantics { contentDescription = loading }) { Grey(60.dp, radius = 12.dp) }
            } else if (clients.isEmpty()) About(stringResource(R.string.no_clients), Modifier.padding(bottom = 12.dp))
            else Column { clients.forEach { client -> key(client.id) { ClientRow(client, !ending.busy, { chatting = client }, { more = client }) { stopping = client } } } }
        }
    }
    chatting?.let { client ->
        ChatSheet(client.id, client.name.orEmpty()) {
            chatting = null
            scope.launch { load() } // they may have ended it while it was open
        }
    }
    more?.let { client ->
        MenuSheet(client.name ?: client.email, listOf(MenuAction(stringResource(R.string.end_coaching), danger = true) { stopping = client }), { more = null }) {
            About(client.email)
        }
    }
    stopping?.let { client ->
        val end = { ending.run { coaching.end(client) } }
        if (client.isActive) Confirm(stringResource(R.string.stop_coaching, client.name.orEmpty()), stringResource(R.string.stop_coaching_body), stringResource(R.string.end), end) { stopping = null }
        else Confirm(stringResource(R.string.cancel_invite_title), stringResource(R.string.cancel_invite_body, client.email), stringResource(R.string.cancel_invite), end) { stopping = null }
    }
}

@Composable
private fun InviteForm() = Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(12.dp)) {
    val coaching = LocalMember.current.coaching
    val saving = remember { Saving(coaching::launch) }
    val keys = LocalFocusManager.current
    var email by remember { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf<String?>(null) }
    var invited by remember { mutableIntStateOf(0) } // a fresh box after each one
    Heading(stringResource(R.string.invite_client), 22)
    val check = Check(LoginRules.emailError(email))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        key(invited) {
            FormBox(stringResource(R.string.client_email), email, BoxKind.Email, check, Modifier.weight(1f).alignBoxes(this), hint = "name@example.com", tried = tried) {
                email = it.trim()
                sent = null
            }
        }
        PillButton(stringResource(if (saving.busy) R.string.sending else R.string.invite), {
            tried = true
            sent = null
            saving.error = null
            if (check.error == null) {
                keys.clearFocus()
                saving.run {
                    coaching.invite(email)
                    sent = email
                    email = ""
                    tried = false
                    invited++
                }
            }
        }, Modifier.alignBoxes(this).boxMiddle(), Pill.Filled, !saving.busy)
    }
    About(stringResource(R.string.invite_about))
    // The same words whoever it is: the API never says whether they have an account
    sent?.let { RightText(stringResource(R.string.invite_sent_to, it)) }
    saving.error?.let { WrongText(it.text(), 14) }
}

@Composable
private fun ClientRow(client: Client, enabled: Boolean, chat: () -> Unit, more: () -> Unit, stop: () -> Unit) {
    val member = LocalMember.current
    val new = member.coaching.unreadIn(client.id)
    val name = client.name ?: client.email

    @Composable
    fun words(modifier: Modifier) = Column(modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
        Text(name, color = colours.ink, style = archivo(16))
        if (!client.isActive) Text(stringResource(R.string.invite_sent_on, dayOf(client.since).short), color = colours.quiet, maxLines = 1, overflow = TextOverflow.Ellipsis, style = archivo(13))
    }

    @Composable
    fun buttons() = Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (client.isActive) {
            val label = stringResource(R.string.more_for, name)
            IconButton(more, Modifier.semantics { contentDescription = label }, enabled) { Icon(painterResource(R.drawable.more), null, tint = colours.quiet) }
            val messages = stringResource(R.string.messages_with, name)
            val said = if (new > 0) "$messages, ${stringResource(R.string.count_new, countText(new))}" else messages
            Box {
                RoundButton(R.drawable.bubble, said, onClick = chat)
                CountBadge(new, Modifier.align(Alignment.TopEnd).offset(4.dp, (-4).dp))
            }
            val open = stringResource(R.string.open_named, name)
            PillButton(stringResource(R.string.open), { member.openClient(client.id, null) }, Modifier.semantics { contentDescription = open })
        } else SmallButton(stringResource(R.string.cancel), colours.wrong, enabled = enabled, onClick = stop)
    }
    HorizontalDivider(color = colours.cardEdge)
    // Side by side, or under each other in the largest text sizes
    if (LocalDensity.current.fontScale > 1.4f) Column(Modifier.fillMaxWidth().padding(vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
        words(Modifier)
        buttons()
    } else Row(Modifier.heightIn(min = 72.dp).padding(vertical = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        words(Modifier.weight(1f))
        buttons()
    }
}
