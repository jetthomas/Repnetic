package com.jetthomas.repnetic

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import kotlinx.coroutines.launch

private sealed interface CoachOpen {
    class Chat(val pt: MyCoach.Pt, val past: Boolean) : CoachOpen
    class End(val pt: MyCoach.Pt) : CoachOpen
    class Clear(val pt: MyCoach.Pt) : CoachOpen
}

// Words in grey, under a card's title
@Composable
fun About(text: String, modifier: Modifier = Modifier) = Text(text, modifier, colours.quiet, style = archivo(14))

// A member's PT: who, since when, their messages, what they can see, and End. Once it has ended the messages stay here,
// to read or delete, and the tab goes with the last of them. back: it's a page of Account, for a PT who has one too
@Composable
fun CoachScreen(back: (() -> Unit)? = null) {
    val coaching = LocalMember.current.coaching
    val scope = rememberCoroutineScope()
    val saving = remember { Saving(coaching::launch) }
    var open by remember { mutableStateOf<CoachOpen?>(null) }
    var failed by remember { mutableStateOf<ApiError?>(null) }
    val mine = coaching.mine
    val pt = mine?.active
    val past = mine?.past.orEmpty()
    val shown = pt ?: past.singleOrNull() // the page is one PT's: the one they have, or the only one they had
    suspend fun load() {
        failed = try {
            coaching.loadMine()
            null
        } catch (e: ApiError) {
            e.takeIf { coaching.mine == null } // without signal, what's shown from last time says enough
        }
    }
    LaunchedEffect(coaching.news) { load() } // the newest message, on the card

    RefreshPage(::load) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (back != null) QuietButton(stringResource(R.string.back_to_account), Modifier.offset(x = (-12).dp, y = (-8).dp), quiet = true, onClick = back)
            Heading(shown?.name ?: stringResource(R.string.your_pt), 32)
            if (pt?.since != null) About(stringResource(R.string.pt_since, dayOf(pt.since).short))
            else shown?.endedAt?.let { About(stringResource(R.string.ended_on, dayOf(it).short)) }
        }
        failed?.let { LoadFailed(it.text(), ::load) }
        saving.error?.let { WrongText(it.text(), 14) }
        if (mine == null && failed == null) {
            val loading = stringResource(R.string.loading)
            Box(Modifier.clearAndSetSemantics { contentDescription = loading }) { Grey(180.dp, radius = 16.dp) }
        }
        if (pt != null) {
            MessagesCard(pt) { open = CoachOpen.Chat(pt, false) }
            Column(Modifier.panel().padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 8.dp), Arrangement.spacedBy(12.dp)) {
                Heading(stringResource(R.string.what_they_see), 22)
                About(stringResource(R.string.what_they_see_about))
                About(stringResource(R.string.messages_private, firstName(pt.name)))
                Box(Modifier.offset(x = (-12).dp)) { SmallButton(stringResource(R.string.end_coaching), colours.wrong, enabled = !saving.busy) { open = CoachOpen.End(pt) } }
            }
        }
        past.forEach { gone ->
            val first = firstName(gone.name)
            Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(12.dp)) {
                Heading(if (gone == shown) stringResource(R.string.messages) else stringResource(R.string.messages_with, gone.name), 22)
                About(
                    if (gone == shown) stringResource(R.string.past_messages, first)
                    else stringResource(R.string.past_messages_since, gone.endedAt?.let { dayOf(it).short }.orEmpty(), first),
                )
                SideBySide({ MainButton(stringResource(R.string.delete), !saving.busy, { open = CoachOpen.Clear(gone) }, outline = true, red = true) }) {
                    MainButton(stringResource(R.string.read_messages), true, { open = CoachOpen.Chat(gone, true) }, outline = true)
                }
            }
        }
    }
    when (val now = open) {
        null -> {}
        is CoachOpen.Chat -> ChatSheet(now.pt.id, now.pt.name, now.past) {
            open = null
            scope.launch { load() }
        }
        is CoachOpen.End -> Confirm(
            stringResource(R.string.end_mine, now.pt.name), stringResource(R.string.end_mine_body), stringResource(R.string.end), { saving.run { coaching.endMine(now.pt) } },
        ) { open = null }
        is CoachOpen.Clear -> Confirm(
            stringResource(R.string.delete_chat, now.pt.name),
            stringResource(if (pt != null || past.size > 1 || back != null) R.string.delete_chat_body else R.string.delete_chat_tab_body), stringResource(R.string.delete),
            {
                saving.run {
                    coaching.deleteChat(now.pt)
                    if (coaching.mine?.let { it.active == null && it.past.isEmpty() } == true) back?.invoke()
                }
            },
        ) { open = null }
    }
}

@Composable
private fun MessagesCard(pt: MyCoach.Pt, open: () -> Unit) = Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(12.dp)) {
    val new = LocalMember.current.coaching.unreadIn(pt.id)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Heading(stringResource(R.string.messages), 22, Modifier.weight(1f))
        if (new > 0) Text(
            stringResource(R.string.count_new, countText(new)), Modifier.background(plateRed, CircleShape).padding(horizontal = 12.dp, vertical = 4.dp),
            Color.White, style = archivo(13, 700).figures(),
        )
    }
    val last = pt.last
    if (last == null) About(stringResource(R.string.no_messages_ask, firstName(pt.name))) else Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
        Row {
            Text(if (last.mine) stringResource(R.string.you) else firstName(pt.name), Modifier.weight(1f).alignByBaseline(), colours.ink, style = archivo(15, 600))
            val day = dayOf(last.sentAt)
            About(if (day == LocalDate.now()) stringResource(R.string.today_at, timeText(last.sentAt)) else day.short, Modifier.alignByBaseline())
        }
        Text(last.text.ifEmpty { stringResource(R.string.message_deleted) }, color = colours.quiet, maxLines = 3, overflow = TextOverflow.Ellipsis, style = archivo(16).copy(textDirection = TextDirection.Content))
    }
    Box(Modifier.padding(top = 4.dp)) { MainButton(stringResource(R.string.open_messages), true, open) }
}
