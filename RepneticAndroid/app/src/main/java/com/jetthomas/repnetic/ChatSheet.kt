package com.jetthomas.repnetic

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

// How many are new, in red
@Composable
fun CountBadge(count: Int, modifier: Modifier = Modifier) {
    if (count > 0) CapText(1.3f) { // what it's on says it
        Box(modifier.clearAndSetSemantics {}.background(plateRed, CircleShape).defaultMinSize(20.dp, 20.dp).padding(horizontal = 5.dp), Alignment.Center) {
            Text(countText(count), color = Color.White, maxLines = 1, softWrap = false, style = archivo(12, 700).figures())
        }
    }
}

fun countText(count: Int) = if (count > 99) "99+" else "$count"

// Something that just worked
@Composable
fun RightText(text: String) = Text(text, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.right, style = archivo(14, 500))

fun timeText(date: String): String =
    DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(Words.locale).format(Instant.parse(date).atZone(ZoneId.systemDefault()))

// "Today", "Yesterday", "Monday 21 December"
@Composable
private fun dayLine(day: LocalDate) = when (day) {
    LocalDate.now() -> stringResource(R.string.today)
    LocalDate.now().minusDays(1) -> stringResource(R.string.yesterday)
    else -> day.text("EEEEdMMMM")
}

// Whether the app is the one being looked at
@Composable
fun isOnScreen() = LocalLifecycleOwner.current.lifecycle.currentStateAsState().value.isAtLeast(Lifecycle.State.RESUMED)

private sealed interface ChatOpen {
    class Menu(val message: ChatMessage) : ChatOpen
    class Delete(val message: ChatMessage) : ChatOpen
    data object Report : ChatOpen
}

private data class Editing(val id: Int, val was: String, val text: String)

// Enough of a message to know it by
private fun brief(text: String) = if (text.length > 40) text.take(40).trim() + "…" else text

// The messages between a PT and a client, the same for both. past: known to have ended
@Composable
fun ChatSheet(id: Int, name: String, past: Boolean = false, onClose: () -> Unit) {
    val coaching = LocalMember.current.coaching
    val chat = coaching.chat(id)
    val first = firstName(name)
    val ended = past || chat.page?.ended == true
    val canWrite = !chat.gone && !ended
    var open by remember { mutableStateOf<ChatOpen?>(null) }
    var editing by remember { mutableStateOf<Editing?>(null) }
    var reported by remember { mutableStateOf(false) }
    val changing = remember { Saving(coaching::launch) }
    val typing = remember { FocusRequester() }
    // As it opens, back on screen, and as something happens in a chat. Not while the phone is away: nobody has read them
    val isOnScreen = isOnScreen()
    LaunchedEffect(coaching.news, isOnScreen) { if (isOnScreen) chat.look { coaching.hasRead(id) } }

    // "May have": they could have opened it since the last look
    @Composable
    fun seen(message: Int) = stringResource(if (chat.messages.find { it.id == message }?.readAt == null) R.string.may_have_seen else R.string.has_read, first)

    Sheet(onClose) { close ->
        Column(Modifier.fillMaxSize().imePadding()) {
            Row(Modifier.padding(start = 20.dp, end = 20.dp, bottom = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                Heading(name, 22, Modifier.weight(1f))
                if (chat.messages.isNotEmpty() && !chat.gone) QuietButton(stringResource(R.string.report), quiet = true) { open = ChatOpen.Report }
                PillButton(stringResource(R.string.close), { close {} })
            }
            Box(Modifier.weight(1f).fillMaxWidth(), Alignment.Center) {
                if (!chat.gone) Messages(chat, first, canWrite) { open = ChatOpen.Menu(it) }
                val instead = when {
                    chat.gone -> stringResource(R.string.chat_ended)
                    chat.messages.isNotEmpty() || chat.waiting.isNotEmpty() -> null
                    chat.page != null -> stringResource(R.string.say_hello, first)
                    chat.error == null -> stringResource(R.string.loading_messages)
                    else -> null
                }
                if (instead != null) Text(instead, Modifier.padding(horizontal = 20.dp), colours.quiet, textAlign = TextAlign.Center, style = archivo(15))
            }
            HorizontalDivider(color = colours.cardEdge)
            Column(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
                chat.error?.takeIf { !chat.gone }?.let { WrongText(it.text(), 14) }
                if (reported) RightText(stringResource(R.string.report_sent))
                changing.error?.let { WrongText(it.text(), 14) }
                if (ended) Text(stringResource(R.string.no_new_messages), Modifier.fillMaxWidth(), colours.quiet, textAlign = TextAlign.Center, style = archivo(14))
                else if (!chat.gone) {
                    editing?.let { now ->
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            val ink = colours.ink
                            val word = stringResource(R.string.editing)
                            val seen = seen(now.id)
                            Text(buildAnnotatedString {
                                withStyle(SpanStyle(ink, fontWeight = FontWeight(600))) { append(word) }
                                append(" $seen")
                            }, Modifier.weight(1f), colours.quiet, style = archivo(13))
                            SmallButton(stringResource(R.string.cancel)) {
                                editing = null
                                changing.error = null
                            }
                        }
                    }
                    val now = editing
                    Write(
                        now?.text ?: chat.text, first, now != null, !(now != null && changing.busy), typing,
                        { text -> if (now == null) chat.text = text else editing = now.copy(text = text) },
                    ) { words ->
                        if (now == null) {
                            chat.text = ""
                            reported = false
                            chat.send(words)
                        } else if (words == now.was) editing = null else changing.run {
                            chat.edit(now.id, words)
                            editing = null
                        }
                    }
                }
            }
        }
        when (val now = open) {
            null -> {}
            is ChatOpen.Menu -> MenuSheet("“${brief(now.message.text)}”", listOf(
                MenuAction(stringResource(R.string.edit)) {
                    editing = Editing(now.message.id, now.message.text, now.message.text)
                    typing.requestFocus()
                },
                MenuAction(stringResource(R.string.delete), danger = true) { open = ChatOpen.Delete(now.message) },
            ), { open = null })
            is ChatOpen.Delete -> Confirm(
                stringResource(R.string.delete_message), stringResource(R.string.delete_message_body, seen(now.message.id), stringResource(R.string.message_deleted)), stringResource(R.string.delete),
                {
                    if (editing?.id == now.message.id) editing = null
                    changing.run { chat.delete(now.message.id) }
                },
            ) { open = null }
            ChatOpen.Report -> ReportSheet(name, { chat.report(it) }, { reported = true }) { open = null }
        }
    }
}

// What's been said

@Composable
private fun Messages(chat: Chat, first: String, canWrite: Boolean, more: (ChatMessage) -> Unit) {
    val coaching = LocalMember.current.coaching
    val all = chat.messages
    val waiting = chat.waiting
    val older = remember { Saving(coaching::launch) }
    val list = rememberLazyListState()
    val last = all.lastOrNull()?.id
    // At the end, a new one comes into view. Further up, what's being read stays where it is
    LaunchedEffect(last) { if (list.firstVisibleItemIndex <= 1) list.scrollToItem(0) }
    LaunchedEffect(waiting.size) { if (waiting.isNotEmpty()) list.animateScrollToItem(0) }
    val days = all.map { dayOf(it.sentAt) }
    // "Read" goes under the last of the member's own that was, "Sent" under the last of all until it is
    val lastRead = all.lastOrNull { it.mine && it.text.isNotEmpty() && it.readAt != null }?.id
    val lastMine = all.lastOrNull { it.mine && it.text.isNotEmpty() }?.id
    val said = stringResource(R.string.messages)
    LazyColumn(Modifier.fillMaxSize().semantics { contentDescription = said }, list, PaddingValues(horizontal = 20.dp), reverseLayout = true) {
        itemsIndexed(waiting.asReversed(), key = { _, it -> it.id }) { _, m ->
            Column(Modifier.padding(bottom = 4.dp), Arrangement.spacedBy(4.dp)) {
                Bubble(m.text, true, true, first)
                if (m.error == null) Under(stringResource(R.string.sending), true)
                else Row(Modifier.fillMaxWidth(), Arrangement.End, Alignment.CenterVertically) {
                    Text(if (m.error.status == null) stringResource(R.string.not_sent) else m.error.text(), Modifier.weight(1f, false).semantics { liveRegion = LiveRegionMode.Polite }, colours.wrong, style = archivo(13))
                    if (canWrite) SmallButton(stringResource(R.string.try_again)) { chat.deliver(m) }
                    SmallButton(stringResource(R.string.delete)) { chat.drop(m) }
                }
            }
        }
        itemsIndexed(all.asReversed(), key = { _, it -> it.id }) { back, m ->
            val i = all.lastIndex - back
            val end = i == all.lastIndex || all[i + 1].mine != m.mine || days[i + 1] != days[i]
            Column(Modifier.padding(bottom = 4.dp), Arrangement.spacedBy(4.dp)) {
                if (i == 0 || days[i - 1] != days[i]) {
                    Text(dayLine(days[i]), Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 4.dp).semantics { heading() }, colours.quiet, textAlign = TextAlign.Center, style = archivo(13))
                }
                Bubble(m.text, m.mine, end, first, if (m.mine && m.text.isNotEmpty() && canWrite) ({ more(m) }) else null)
                val receipt = if (m.id == lastRead) stringResource(R.string.read_at, timeText(m.readAt!!)) else if (m.id == lastMine) stringResource(R.string.sent) else null
                val edited = m.edited && m.text.isNotEmpty()
                if (end || receipt != null || edited) {
                    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 8.dp), Arrangement.spacedBy(12.dp, if (m.mine) Alignment.End else Alignment.Start)) {
                        if (end) Text(timeText(m.sentAt), color = colours.quiet, style = archivo(12))
                        if (edited) Text(stringResource(R.string.edited), color = colours.quiet, style = archivo(12))
                        if (receipt != null) Text(receipt, color = colours.ink, style = archivo(12, 600))
                    }
                }
            }
        }
        if (chat.page?.more == true) item("more") {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                older.error?.let { WrongText(it.text(), 14) }
                QuietButton(stringResource(if (older.busy) R.string.loading_dots else R.string.show_earlier), enabled = !older.busy, quiet = true) { older.run { chat.loadOlder() } }
            }
        }
    }
}

@Composable
private fun Bubble(text: String, mine: Boolean, end: Boolean, first: String, more: (() -> Unit)? = null) {
    val gone = text.isEmpty()
    val tail = if (end) 4.dp else 20.dp
    val shape = RoundedCornerShape(20.dp, 20.dp, if (mine) tail else 20.dp, if (mine) 20.dp else tail)
    val words = if (gone) stringResource(R.string.message_deleted) else text
    val said = "${if (mine) stringResource(R.string.you) else first}: $words"
    Row(
        Modifier.fillMaxWidth().padding(start = if (!mine) 0.dp else if (more == null) 64.dp else 16.dp, end = if (mine) 0.dp else 64.dp),
        if (mine) Arrangement.End else Arrangement.Start, Alignment.CenterVertically,
    ) {
        if (more != null) {
            val label = stringResource(R.string.more_for, "“${brief(text)}”")
            Box(Modifier.size(48.dp, 40.dp).clip(CircleShape).clickable(role = Role.Button, onClick = more).semantics { contentDescription = label }, Alignment.Center) {
                Icon(painterResource(R.drawable.more), null, Modifier.size(20.dp), colours.quiet)
            }
        }
        Text(
            words,
            Modifier.weight(1f, false).semantics { contentDescription = said }.background(if (gone) Color.Transparent else if (mine) colours.ink else colours.muted, shape)
                .then(if (gone) Modifier.border(1.dp, colours.cardEdge, shape) else Modifier).padding(horizontal = 16.dp, vertical = 9.dp),
            if (gone) colours.quiet else if (mine) colours.onInk else colours.ink, style = archivo(16).copy(textDirection = TextDirection.Content),
        )
    }
}

@Composable
private fun Under(text: String, mine: Boolean) =
    Text(text, Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 8.dp), colours.quiet, textAlign = if (mine) TextAlign.End else TextAlign.Start, style = archivo(12))

// Writing one: a box that grows to six lines, and its button

@Composable
private fun Write(text: String, first: String, editing: Boolean, enabled: Boolean, focus: FocusRequester, onChange: (String) -> Unit, send: (String) -> Unit) {
    val words = text.trim()
    val left = 2000 - text.length
    var focused by remember { mutableStateOf(false) }
    val hint = stringResource(R.string.message_to, first)
    val label = if (editing) stringResource(R.string.edit_message) else hint
    val shape = RoundedCornerShape(24.dp)
    val buzz = LocalHapticFeedback.current
    // Text that isn't typed, one being edited, has the cursor at its end
    var field by remember { mutableStateOf(TextFieldValue()) }
    val now = if (field.text == text) field else TextFieldValue(text, TextRange(text.length))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) {
        BasicTextField(
            now, {
                field = if (it.text.length <= 2000) it else TextFieldValue(it.text.take(2000), TextRange(2000))
                onChange(field.text)
            },
            Modifier.weight(1f).focusRequester(focus).onFocusChanged { focused = it.isFocused }.semantics { contentDescription = label },
            textStyle = archivo(16).copy(color = colours.ink, textDirection = TextDirection.Content), cursorBrush = SolidColor(colours.ink), maxLines = 6,
            keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences),
        ) { input ->
            Box(
                Modifier.heightIn(min = 48.dp).background(colours.inset, shape).border(if (focused) 2.dp else 1.dp, if (focused) colours.ink else colours.fieldEdge, shape)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                Alignment.CenterStart,
            ) {
                if (text.isEmpty()) Text(hint, color = colours.quiet, maxLines = 1, overflow = TextOverflow.Ellipsis, style = archivo(16))
                Box(Modifier.fillMaxWidth(), propagateMinConstraints = true) { input() }
            }
        }
        PillButton(stringResource(if (editing) R.string.save else R.string.send), {
            buzz.performHapticFeedback(HapticFeedbackType.SegmentTick)
            send(words)
        }, look = Pill.Filled, enabled = words.isNotEmpty() && enabled)
    }
    if (left < 100) Text(stringResource(R.string.characters_left, left), color = colours.quiet, style = archivo(13))
}

// Sends the last messages to the Repnetic team, with a reason if they give one
@Composable
private fun ReportSheet(name: String, send: suspend (String) -> Unit, sent: () -> Unit, onClose: () -> Unit) {
    val coaching = LocalMember.current.coaching
    val saving = remember { Saving(coaching::launch) }
    var why by remember { mutableStateOf("") }
    FormSheet(onClose, saving.busy, fits = true, foot = { close ->
        saving.error?.let { WrongText(it.text(), 14) }
        SideBySide({ MainButton(stringResource(R.string.cancel), !saving.busy, { close {} }, outline = true) }) {
            MainButton(stringResource(if (saving.busy) R.string.sending else R.string.send_report), !saving.busy, {
                saving.run {
                    send(why)
                    sent()
                    close {}
                }
            })
        }
    }) {
        SheetTitle(stringResource(R.string.report_named, name))
        Text(stringResource(R.string.report_about, firstName(name)), color = colours.quiet, style = archivo(15))
        Labelled(R.string.whats_wrong) {
            TextBox(why, stringResource(R.string.whats_wrong), { it.take(1000) }, { why = it }, Modifier.fillMaxWidth(), keyboard = KeyboardOptions(KeyboardCapitalization.Sentences), lines = 3)
        }
    }
}
