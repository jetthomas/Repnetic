package com.jetthomas.repnetic

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.Settings as PhoneSettings
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.RequestPermission
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import kotlin.math.min
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

private enum class AccountSheet { Weight, Tape, Plus, Leave, Deactivate, Delete }

// Who they are, Plus, the weigh-ins, and the settings, each group of them a page of its own
@Composable
fun AccountScreen(session: Session, account: Account) {
    val member = LocalMember.current
    val open = member.open
    var sheet by rememberSaveable { mutableStateOf<AccountSheet?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    // A reminder to weigh in was tapped
    LaunchedEffect(session.tapped) {
        if (session.tapped == Alerts.Kind.Weigh) {
            session.tapped = null
            sheet = AccountSheet.Weight
        }
    }
    Page {
        Heading(stringResource(R.string.account), 32)
        ProfileCard(session, account)
        PlusCard(session, account) { sheet = AccountSheet.Plus }
        // A PT's own one: a member who isn't a PT has a tab for theirs
        if (account.isCoach && (account.hasPt || account.pastPt)) Group(null, {
            val new = member.coaching.unread(asPt = false)
            OpenRow(stringResource(R.string.your_pt), if (new > 0) stringResource(R.string.count_new, countText(new)) else stringResource(R.string.your_pt_about)) { open(AppPage.Coach) }
        })
        Group(
            R.string.progress_and_measurements,
            { OpenRow(R.string.progress, R.string.progress_about) { open(AppPage.Progress) } },
            { OpenRow(R.string.body_weight_title, R.string.body_weight_about) { sheet = AccountSheet.Weight } },
            { OpenRow(R.string.measurements, R.string.measurements_about) { sheet = AccountSheet.Tape } },
        )
        Group(
            R.string.settings,
            { OpenRow(R.string.workouts, R.string.workouts_about) { open(AppPage.WorkoutSettings) } },
            { OpenRow(R.string.food_and_weight, R.string.food_and_weight_about) { open(AppPage.FoodSettings) } },
            { OpenRow(R.string.app_page, R.string.app_page_about) { open(AppPage.AppSettings) } },
            { OpenRow(R.string.sign_in_page, R.string.sign_in_page_about) { open(AppPage.SignIn) } },
            { OpenRow(R.string.your_data, R.string.your_data_about) { open(AppPage.YourData) } },
            { OpenRow(R.string.help, R.string.help_about) { open(AppPage.Help) } },
        )
        Column(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
            val waiting = member.workouts.stillToSend
            if (waiting > 0) Text(pluralStringResource(R.plurals.waiting_log_out, waiting, waiting), Modifier.fillMaxWidth(), colours.quiet, style = archivo(14))
            ErrorMessage(error)
            LogOutButton(session, main = true) { error = it }
            QuietButton(stringResource(R.string.leave), quiet = true) { sheet = AccountSheet.Leave }
        }
    }
    val close = { sheet = null }
    when (sheet) {
        null -> {}
        AccountSheet.Weight -> WeightSheet(close)
        AccountSheet.Tape -> MeasurementsSheet(close)
        AccountSheet.Plus -> FittedSheet(close) { shut ->
            SheetTitle(stringResource(R.string.your_membership))
            Text(stringResource(R.string.paid_on_site), color = colours.quiet, style = archivo(15))
            MainButton(stringResource(R.string.done), true, { shut {} }, outline = true)
        }
        AccountSheet.Leave -> MenuSheet(
            stringResource(R.string.leave),
            listOf(
                MenuAction(stringResource(R.string.deactivate)) { sheet = AccountSheet.Deactivate },
                MenuAction(stringResource(R.string.delete), danger = true) { sheet = AccountSheet.Delete },
            ), close,
        ) { Text(stringResource(R.string.leave_about), color = colours.quiet, style = archivo(15)) }
        AccountSheet.Deactivate -> CloseForm(session, account, forGood = false, close)
        AccountSheet.Delete -> CloseForm(session, account, forGood = true, close)
    }
}

// Plus is bought on the website, so nothing to buy or open here: only what it is, and how it's going
@Composable
private fun PlusCard(session: Session, account: Account, manage: () -> Unit) = Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(4.dp)) {
    val until = account.membershipEndsAt?.let { dayOf(it).short }
    Heading(stringResource(R.string.repnetic_plus), 22)
    Text(
        when {
            session.isAdmin -> stringResource(R.string.plus_admin)
            account.membershipStatus == "past_due" -> stringResource(R.string.plus_past_due)
            !account.plus -> stringResource(R.string.plus_is)
            until == null -> stringResource(R.string.plus_on)
            else -> stringResource(if (account.membershipStatus == "trialing") R.string.plus_trial else R.string.plus_until, until)
        },
        color = colours.quiet, style = archivo(14),
    )
    if (!session.isAdmin && account.membershipStatus !in setOf(null, "canceled", "incomplete_expired")) {
        Box(Modifier.padding(top = 12.dp)) { MainButton(stringResource(R.string.manage_membership), true, manage, outline = true) }
    }
}

// The profile

@Composable
private fun ProfileCard(session: Session, account: Account) {
    val context = LocalContext.current
    val member = LocalMember.current
    val saving = remember { Saving(member.calories::launch) }
    var saved by remember { mutableIntStateOf(0) } // each one says so for 3 seconds
    var saysSaved by remember { mutableStateOf(false) }
    var unreadable by remember { mutableStateOf(false) }
    LaunchedEffect(saved) {
        if (saved == 0) return@LaunchedEffect
        saysSaved = true
        delay(3000)
        saysSaved = false
    }
    val photo = remember(account.avatar) { account.avatar?.let { Base64.decode(it, Base64.DEFAULT) }?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }?.asImageBitmap() }
    // Android's own picker: the app sees only the photo picked, and needs no permission for the rest
    val picker = rememberLauncherForActivityResult(PickVisualMedia()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        saysSaved = false
        unreadable = false
        saving.run {
            val square = avatar(context, uri)
            if (square == null) unreadable = true else {
                session.savePhoto(square)
                saved++
            }
        }
    }
    val isLarge = LocalDensity.current.fontScale > 1.4f // beside the name there's no room for it

    @Composable
    fun badge() = Text(
        stringResource(if (session.isAdmin) R.string.admin else if (account.plus) R.string.plus else R.string.free_plan),
        Modifier.background(colours.muted, CircleShape).padding(horizontal = 12.dp, vertical = 4.dp), colours.ink, style = archivo(13, 600),
    )
    Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            if (photo != null) Image(photo, null, Modifier.size(64.dp).clip(CircleShape)) else Box(Modifier.size(64.dp).background(colours.muted, CircleShape), Alignment.Center) {
                val initials = listOfNotNull(account.firstName, account.lastName).mapNotNull { it.firstOrNull() }.ifEmpty { listOf(account.email[0]) }.joinToString("").uppercase()
                CapText(1.2f) { Text(initials, Modifier.semantics { hideFromAccessibility() }, colours.ink, style = archivo(22, 700)) }
            }
            Column(Modifier.weight(1f).align(Alignment.CenterVertically), Arrangement.spacedBy(4.dp)) {
                Text(account.name.ifEmpty { account.email }, color = colours.ink, style = archivo(22, 700, 75f))
                if (account.name.isNotEmpty()) Text(account.email, color = colours.quiet, style = archivo(14))
            }
            if (!isLarge) badge()
        }
        if (isLarge) badge()
        Row(Modifier.offset(x = (-12).dp).padding(bottom = 0.dp)) {
            SmallButton(stringResource(if (photo == null) R.string.add_photo else R.string.change_photo), enabled = !saving.busy) { picker.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly)) }
            if (photo != null) SmallButton(stringResource(R.string.remove_photo), colours.wrong, enabled = !saving.busy) { saving.run { session.savePhoto(null) } }
        }
        if (saysSaved) Text(stringResource(R.string.photo_saved), Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.right, style = archivo(14))
        if (unreadable) WrongText(stringResource(R.string.not_a_photo), 14)
        saving.error?.let { WrongText(it.text(), 14) }
    }
}

// Any photo as a 256-pixel square JPEG in base64, cut from its middle. Drawn again, so where and when it was taken don't
// go with it. null: it can't be read
private suspend fun avatar(context: Context, uri: Uri): String? = withContext(Dispatchers.IO) {
    try {
        fun <T> open(read: (java.io.InputStream) -> T) = context.contentResolver.openInputStream(uri)?.use(read)
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open { BitmapFactory.decodeStream(it, null, size) }
        var step = 1
        while (min(size.outWidth, size.outHeight) / (step * 2) >= 256) step *= 2
        val photo = open { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = step }) } ?: return@withContext null
        val turned = open { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
        val square = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888)
        val scale = 256f / min(photo.width, photo.height)
        Canvas(square).apply { drawColor(android.graphics.Color.WHITE) }.drawBitmap(photo, Matrix().apply {
            postTranslate(-photo.width / 2f, -photo.height / 2f)
            if (turned in setOf(ExifInterface.ORIENTATION_FLIP_HORIZONTAL, ExifInterface.ORIENTATION_TRANSPOSE, ExifInterface.ORIENTATION_TRANSVERSE)) postScale(-1f, 1f)
            postRotate(
                when (turned) {
                    ExifInterface.ORIENTATION_ROTATE_90, ExifInterface.ORIENTATION_TRANSVERSE -> 90f
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                    ExifInterface.ORIENTATION_ROTATE_270, ExifInterface.ORIENTATION_TRANSPOSE -> 270f
                    else -> 0f
                },
            )
            if (turned == ExifInterface.ORIENTATION_FLIP_VERTICAL) postScale(1f, -1f)
            postScale(scale, scale)
            postTranslate(128f, 128f)
        }, Paint(Paint.FILTER_BITMAP_FLAG))
        val jpeg = ByteArrayOutputStream().also { square.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()
        Base64.encodeToString(jpeg, Base64.NO_WRAP)
    } catch (_: IOException) {
        null
    } catch (_: SecurityException) {
        null // the other app took the photo back
    }
}

// What the settings are made of

// Rows in a card, with a line between them
@Composable
fun Group(title: Int?, vararg rows: (@Composable () -> Unit)?) = Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    if (title != null) Text(stringResource(title), Modifier.padding(start = 4.dp, top = 8.dp).semantics { heading() }, colours.quiet, style = archivo(14, 600))
    RowsCard(rows.filterNotNull())
}

@Composable
fun RowsCard(rows: List<@Composable () -> Unit>) = Column(Modifier.panel().clip(RoundedCornerShape(16.dp))) {
    rows.forEachIndexed { i, row ->
        if (i > 0) HorizontalDivider(color = colours.cardEdge)
        row()
    }
}

@Composable
fun RowWords(name: String, about: String?, modifier: Modifier = Modifier) = Column(modifier, Arrangement.spacedBy(4.dp)) {
    Text(name, color = colours.ink, style = archivo(16))
    if (about != null) Text(about, color = colours.quiet, style = archivo(13))
}

private fun Modifier.row() = fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 20.dp, vertical = 10.dp)

@Composable
fun OpenRow(name: String, about: String, open: () -> Unit) = Box(Modifier.clickable(role = Role.Button, onClick = open).row(), Alignment.CenterStart) { RowWords(name, about) }

@Composable
fun OpenRow(name: Int, about: Int, open: () -> Unit) = OpenRow(stringResource(name), stringResource(about), open)

@Composable
fun SwitchRow(name: Int, about: Int, on: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) = Row(
    Modifier.toggleable(on, enabled, Role.Switch, onValueChange = onChange).row().alpha(if (enabled) 1f else 0.5f), Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
) {
    RowWords(stringResource(name), stringResource(about), Modifier.weight(1f))
    RedSwitch(on, onChange = null)
}

// Something that's picked, or changed by a button at its end. said: what just worked, under it
@Composable
fun ControlRow(name: String, about: String? = null, said: String? = null, control: @Composable () -> Unit = {}) = Column(Modifier.row(), Arrangement.Center) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        RowWords(name, about, Modifier.weight(1f))
        control()
    }
    if (said != null) Text(said, Modifier.padding(top = 8.dp, bottom = 4.dp).semantics { liveRegion = LiveRegionMode.Polite }, colours.ink, style = archivo(14))
}

// A button that's only its words
@Composable
fun SmallButton(text: String, colour: Color = colours.ink, said: String = text, enabled: Boolean = true, onClick: () -> Unit) = Box(
    Modifier.clip(CircleShape).clickable(enabled, role = Role.Button, onClick = onClick).alpha(if (enabled) 1f else 0.5f).heightIn(min = 48.dp).padding(horizontal = 12.dp).semantics { contentDescription = said },
    Alignment.Center,
) { Text(text, Modifier.semantics { hideFromAccessibility() }, colour, style = archivo(14, 600)) }

// A page over Account, or over one of its pages
@Composable
fun SubPage(title: Int, back: () -> Unit, backText: Int = R.string.back_to_account, content: @Composable ColumnScope.() -> Unit) = Page {
    BackTitle(backText, title, back)
    content()
}

// The settings

@Composable
fun WorkoutSettings(settings: Settings, back: () -> Unit) {
    val open = LocalMember.current.open
    var unit by remember { mutableStateOf(settings.unit) }
    var rest by remember { mutableIntStateOf(settings.rest) }
    var showsRir by remember { mutableStateOf(settings.showsRir) }
    SubPage(R.string.workouts, back) {
        Group(
            null,
            {
                ControlRow(stringResource(R.string.weight_unit)) {
                    SingleChoiceSegmentedButtonRow {
                        WeightUnit.entries.forEachIndexed { i, choice ->
                            SegmentedButton(
                                unit == choice, {
                                    unit = choice
                                    settings.unit = choice
                                },
                                SegmentedButtonDefaults.itemShape(i, WeightUnit.entries.size),
                                colors = SegmentedButtonDefaults.colors(
                                    activeContainerColor = colours.muted, activeContentColor = colours.ink, activeBorderColor = colours.fieldEdge,
                                    inactiveContainerColor = colours.card, inactiveContentColor = colours.quiet, inactiveBorderColor = colours.fieldEdge,
                                ),
                                icon = {},
                            ) { Text(choice.name, style = archivo(14, 600)) }
                        }
                    }
                }
            },
            {
                ControlRow(stringResource(R.string.default_rest), stringResource(R.string.default_rest_about)) {
                    PickButton(stringResource(R.string.default_rest), Settings.restChoices.filter { it >= 60 || it == rest }.map { it to clock(it.toLong()) }, rest) {
                        rest = it
                        settings.rest = it
                    }
                }
            },
            {
                SwitchRow(R.string.show_rir, R.string.show_rir_about, showsRir) {
                    showsRir = it
                    settings.showsRir = it
                }
            },
            { OpenRow(R.string.my_exercises, R.string.my_exercises_about) { open(AppPage.MyExercises) } },
            { OpenRow(R.string.import_workouts, R.string.import_workouts_about) { open(AppPage.Importing) } },
            { SwitchRow(R.string.workout_tab, R.string.workout_tab_about, settings.showsWorkout) { settings.showsWorkout = it } },
        )
    }
}

@Composable
fun oftenText(days: Int) = if (days == 1) stringResource(R.string.every_day) else if (days == 7) stringResource(R.string.once_a_week) else stringResource(R.string.every_days, days)

@Composable
fun FoodSettings(settings: Settings, back: () -> Unit) {
    var water by remember { mutableIntStateOf(settings.water) }
    var showsRecipes by remember { mutableStateOf(settings.showsRecipes) }
    SubPage(R.string.food_and_weight, back) {
        Group(
            null,
            {
                ControlRow(stringResource(R.string.weigh_in), stringResource(R.string.weigh_in_about)) {
                    PickButton(stringResource(R.string.weigh_in), (1..7).map { it to oftenText(it) }, settings.weighInEvery) { settings.weighInEvery = it }
                }
            },
            {
                ControlRow(stringResource(R.string.water_goal), stringResource(R.string.water_goal_about)) {
                    PickButton(stringResource(R.string.water_goal), Settings.waterChoices.map { it to WaterUnit.of(settings.unit).text(it) }, water) {
                        water = it
                        settings.water = it
                    }
                }
            },
            {
                SwitchRow(R.string.recipes, R.string.recipes_switch, showsRecipes) {
                    showsRecipes = it
                    settings.showsRecipes = it
                }
            },
            { SwitchRow(R.string.calories_tab, R.string.calories_tab_about, settings.showsCalories) { settings.showsCalories = it } },
        )
    }
}

@Composable
fun AppSettings(session: Session, back: () -> Unit) {
    val settings = session.settings
    val saving = rememberSaving()
    val context = LocalContext.current
    var canNotify by remember { mutableStateOf(Alerts.canNotify(context)) }
    var wanted by remember { mutableStateOf<((Boolean) -> Unit)?>(null) } // the switch waiting for an answer
    var asksExact by rememberSaveable { mutableStateOf(false) }
    val anyOn = settings.remindsTrain || settings.remindsWeigh || settings.tellsRest
    var refused by rememberSaveable { mutableStateOf(false) }
    val blocked = !canNotify && (refused || anyOn)
    fun tellRest() {
        if (Alerts.canBeExact(context)) settings.tellsRest = true else asksExact = true
    }
    val ask = rememberLauncherForActivityResult(RequestPermission()) { yes ->
        canNotify = yes && Alerts.canNotify(context)
        if (canNotify) wanted?.invoke(true) else refused = true
        wanted = null
    }
    // Back from the phone's Settings
    LifecycleResumeEffect(Unit) {
        canNotify = Alerts.canNotify(context)
        if (settings.tellsRest && !Alerts.canBeExact(context)) settings.tellsRest = false
        onPauseOrDispose {}
    }

    @Composable
    fun alertRow(name: Int, about: Int, on: Boolean, set: (Boolean) -> Unit) = SwitchRow(name, if (blocked) R.string.alerts_blocked else about, on && !blocked, !blocked) { yes ->
        if (!yes || canNotify) set(yes) else if (Build.VERSION.SDK_INT < 33) refused = true else {
            wanted = set
            ask.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    SubPage(R.string.app_page, back) {
        if (blocked) Group(null, {
            ControlRow(stringResource(R.string.alerts_off), stringResource(R.string.alerts_off_about)) {
                PillButton(stringResource(R.string.open_settings), { context.startActivity(Intent(PhoneSettings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(PhoneSettings.EXTRA_APP_PACKAGE, context.packageName)) })
            }
        })
        Group(
            R.string.reminders,
            { alertRow(R.string.remind_train, R.string.remind_train_about, settings.remindsTrain) { settings.remindsTrain = it } },
            if (settings.remindsTrain && !blocked) ({ DayPicks(settings) }) else null,
            if (settings.remindsTrain && !blocked) ({ TimeRow(R.string.train_time, settings.trainAt) { settings.trainAt = it } }) else null,
            { alertRow(R.string.remind_weigh, R.string.remind_weigh_about, settings.remindsWeigh) { settings.remindsWeigh = it } },
            if (settings.remindsWeigh && !blocked) ({ TimeRow(R.string.weigh_time, settings.weighAt) { settings.weighAt = it } }) else null,
        )
        Group(R.string.in_a_workout, { alertRow(R.string.tell_rest, R.string.tell_rest_about, settings.tellsRest) { if (it) tellRest() else settings.tellsRest = false } })
        val isDark = colours.isDark
        Group(R.string.look, { SwitchRow(R.string.dark_mode, R.string.dark_mode_about, isDark) { settings.look = if (it) "dark" else "light" } })
        Group(null, {
            ControlRow(stringResource(R.string.language), if (Words.language == "en") null else stringResource(R.string.language_not_checked)) {
                PickButton(stringResource(R.string.language), Words.languages.map { it.code to it.name }, Words.language) { saving.run { session.saveLanguage(it) } } // MainActivity opens the app again in it
            }
        })
        saving.error?.let { WrongText(it.text(), 14) }
    }
    // Android lets an app sound to the second only once the member allows it on a page of its own
    if (asksExact) FittedSheet({ asksExact = false }) { close ->
        SheetTitle(stringResource(R.string.allow_alarms), stringResource(R.string.allow_alarms_about))
        MainButton(stringResource(R.string.open_settings), true, {
            close {
                settings.tellsRest = true // switched back off on return if it still isn't allowed
                if (Build.VERSION.SDK_INT >= 31) try {
                    context.startActivity(Intent(PhoneSettings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, "package:${context.packageName}".toUri()))
                } catch (_: ActivityNotFoundException) {
                    settings.tellsRest = false
                }
            }
        })
        MainButton(stringResource(R.string.cancel), true, { close {} }, outline = true)
    }
}

@Composable
private fun DayPicks(settings: Settings) {
    val days = settings.trainDays
    val all = stringResource(R.string.remind_days)
    CapText(1.2f) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp).semantics { contentDescription = all }, Arrangement.spacedBy(4.dp)) {
            Week.days().forEach { date ->
                val day = "${date.dayOfWeek.value}"
                val on = day in days
                val full = date.dayOfWeek.getDisplayName(TextStyle.FULL, Words.locale)
                Box(
                    Modifier.weight(1f).clip(CircleShape).background(if (on) colours.ink else Color.Transparent).border(1.dp, if (on) colours.ink else colours.fieldEdge, CircleShape)
                        .toggleable(on, role = Role.Checkbox) {
                            val next = (if (on) days.replace(day, "") else days + day).toList().sorted().joinToString("")
                            settings.trainDays = next.ifEmpty { "135" }
                            if (next.isEmpty()) settings.remindsTrain = false // no days left is the same as off
                        }.heightIn(min = 48.dp).semantics { contentDescription = full },
                    Alignment.Center,
                ) {
                    Text(
                        date.dayOfWeek.getDisplayName(TextStyle.SHORT, Words.locale), Modifier.semantics { hideFromAccessibility() }, if (on) colours.onInk else colours.ink,
                        maxLines = 1, textAlign = TextAlign.Center, style = archivo(13, 600),
                    )
                }
            }
        }
    }
}

// Opens the phone's own clock
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeRow(spoken: Int, minutes: Int, set: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val now = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(Words.locale).format(LocalTime.of(minutes / 60, minutes % 60))
    val label = stringResource(spoken)
    ControlRow(stringResource(R.string.time)) { PillButton(now, { open = true }, Modifier.semantics { contentDescription = "$label, $now" }) }
    if (open) FittedSheet({ open = false }) { close ->
        val state = rememberTimePickerState(minutes / 60, minutes % 60)
        SheetTitle(label)
        Box(Modifier.fillMaxWidth(), Alignment.Center) {
            TimePicker(
                state,
                colors = TimePickerDefaults.colors(
                    clockDialColor = colours.inset, selectorColor = plateRed, clockDialSelectedContentColor = Color.White, clockDialUnselectedContentColor = colours.ink,
                    timeSelectorSelectedContainerColor = colours.muted, timeSelectorSelectedContentColor = colours.ink, timeSelectorUnselectedContainerColor = colours.inset, timeSelectorUnselectedContentColor = colours.quiet,
                    periodSelectorSelectedContainerColor = colours.muted, periodSelectorSelectedContentColor = colours.ink, periodSelectorUnselectedContentColor = colours.quiet, periodSelectorBorderColor = colours.fieldEdge,
                ),
            )
        }
        MainButton(stringResource(R.string.save), true, { close { set(state.hour * 60 + state.minute) } })
        MainButton(stringResource(R.string.cancel), true, { close {} }, outline = true)
    }
}

private enum class SignInForm { Name, Email, Password, TwoFactorOn, TwoFactorOff }

@Composable
fun SignInSettings(session: Session, account: Account, back: () -> Unit) {
    var open by rememberSaveable { mutableStateOf<SignInForm?>(null) }
    var said by remember { mutableStateOf<Pair<SignInForm, String>?>(null) }
    val nameSaved = stringResource(R.string.name_saved)
    val passwordSaved = stringResource(R.string.password_changed)
    val linkSent = stringResource(R.string.link_sent)

    @Composable
    fun button(text: Int, label: Int, form: SignInForm) {
        val spoken = stringResource(label)
        PillButton(stringResource(text), {
            said = null
            open = form
        }, Modifier.semantics { contentDescription = spoken })
    }
    fun saying(form: SignInForm) = said?.takeIf { it.first == form }?.second

    SubPage(R.string.sign_in_page, back) {
        Group(
            null,
            {
                val blank = account.name.isEmpty()
                ControlRow(stringResource(R.string.name), if (blank) stringResource(R.string.no_name) else account.name, saying(SignInForm.Name)) {
                    button(if (blank) R.string.add else R.string.change, if (blank) R.string.add_name else R.string.change_name, SignInForm.Name)
                }
            },
            { ControlRow(stringResource(R.string.email_short), account.email, saying(SignInForm.Email)) { button(R.string.change, R.string.change_email, SignInForm.Email) } },
            {
                ControlRow(stringResource(R.string.password), if (account.hasPassword) null else stringResource(R.string.no_password, account.confirmWith?.title.orEmpty()), saying(SignInForm.Password)) {
                    if (account.hasPassword) button(R.string.change, R.string.change_password, SignInForm.Password)
                }
            },
            {
                val on = session.twoFactor
                ControlRow(stringResource(R.string.two_factor), stringResource(if (on) R.string.two_factor_on else if (account.hasPassword) R.string.two_factor_off else R.string.two_factor_needs_password)) {
                    if (on) button(R.string.turn_off, R.string.turn_off_two_factor, SignInForm.TwoFactorOff)
                    else if (account.hasPassword) button(R.string.turn_on, R.string.turn_on_two_factor, SignInForm.TwoFactorOn)
                }
            },
        )
    }
    val close = { open = null }
    when (open) {
        null -> {}
        SignInForm.Name -> NameForm(session, account, close) { said = SignInForm.Name to nameSaved }
        SignInForm.Email -> EmailForm(session, account, close) { said = SignInForm.Email to linkSent.format(it) }
        SignInForm.Password -> PasswordForm(session, close) { said = SignInForm.Password to passwordSaved }
        SignInForm.TwoFactorOn -> TwoFactorForm(session, account.email, close)
        SignInForm.TwoFactorOff -> TwoFactorOffForm(session, close)
    }
}

@Composable
fun DataSettings(session: Session, account: Account, back: () -> Unit) {
    val exporting = session.exporting
    val saving = rememberSaving()
    var reading by rememberSaveable { mutableStateOf<Int?>(null) } // the privacy policy or the terms
    SubPage(R.string.your_data, back) {
        Group(
            null,
            account.marketing?.let { on -> { SwitchRow(R.string.marketing, R.string.marketing_about, on) { yes -> saving.run { session.saveMarketing(yes) } } } },
            {
                val percent = exporting.percent
                ControlRow(stringResource(R.string.export_data), stringResource(if (exporting.isWorking) R.string.export_working else R.string.export_about)) {
                    PillButton(
                        if (!exporting.isWorking) stringResource(R.string.export) else if (percent == null) stringResource(R.string.exporting) else stringResource(R.string.exporting_percent, percent),
                        exporting::start, enabled = !exporting.isWorking,
                    )
                }
            },
            { OpenRow(R.string.privacy_policy, R.string.privacy_policy_about) { reading = R.raw.privacy } },
            { OpenRow(R.string.terms, R.string.terms_about) { reading = R.raw.terms } },
        )
        saving.error?.let { WrongText(it.text(), 14) }
    }
    reading?.let { PolicySheet(it) { reading = null } }
}

@Composable
fun HelpSettings(session: Session, account: Account, back: () -> Unit) {
    val saving = rememberSaving()
    val keys = LocalFocusManager.current
    var isIdea by rememberSaveable { mutableStateOf(false) }
    var text by rememberSaveable { mutableStateOf("") }
    var tried by remember { mutableStateOf(false) }
    var sent by rememberSaveable { mutableStateOf(false) }
    var showsComing by rememberSaveable { mutableStateOf(false) }
    SubPage(R.string.help, back) {
        Group(null, { OpenRow(R.string.coming_soon, R.string.coming_soon_about) { showsComing = true } })
        Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
            if (sent) {
                Text(stringResource(R.string.support_sent), Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.ink, style = archivo(16, 500))
                MainButton(stringResource(R.string.send_another), true, { sent = false }, outline = true)
                return@Column
            }
            Labelled(R.string.whats_it_about) {
                Segmented(listOf(false to stringResource(R.string.a_problem), true to stringResource(R.string.an_idea)), isIdea) {
                    isIdea = it
                    tried = false
                }
            }
            val wrong = tried && text.isBlank()
            val label = if (isIdea) R.string.idea_label else R.string.problem_label
            Labelled(label) {
                TextBox(
                    text, stringResource(label), { it.take(1900) }, { text = it }, Modifier.fillMaxWidth(), stringResource(if (isIdea) R.string.idea_hint else R.string.problem_hint),
                    keyboard = androidx.compose.foundation.text.KeyboardOptions(KeyboardCapitalization.Sentences), lines = 5, wrong = wrong,
                )
                if (wrong) WrongText(stringResource(if (isIdea) R.string.idea_missing else R.string.problem_missing))
            }
            Text(stringResource(R.string.reply_to, account.email), color = colours.quiet, style = archivo(14))
            saving.error?.let { WrongText(it.text(), 14) }
            MainButton(stringResource(if (saving.busy) R.string.sending else R.string.send), !saving.busy, {
                tried = true
                if (text.isNotBlank()) {
                    keys.clearFocus()
                    // Support tells the two apart by how it starts
                    saving.run {
                        session.support((if (isIdea) "Idea: " else "") + text)
                        text = ""
                        tried = false
                        sent = true
                    }
                }
            })
        }
    }
    if (showsComing) ComingUpSheet(session) { showsComing = false }
}

@Serializable
data class ComingUp(val id: Int, val title: String, val body: String)

// The list the admins keep
@Composable
private fun ComingUpSheet(session: Session, onClose: () -> Unit) {
    var items by remember { mutableStateOf<List<ComingUp>?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(Unit) {
        try {
            items = session.upcoming()
        } catch (e: ApiError) {
            error = e
        }
    }
    FittedSheet(onClose) { close ->
        SheetTitle(stringResource(R.string.coming_soon), stringResource(R.string.coming_soon_more))
        items?.forEach {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(it.title, color = colours.ink, style = archivo(16, 600))
                Text(it.body, color = colours.quiet, style = archivo(14))
            }
        }
        if (items?.isEmpty() == true) Text(stringResource(R.string.nothing_announced), color = colours.quiet, style = archivo(15))
        error?.let { WrongText(it.text(), 14) } ?: if (items == null) Grey(60.dp, radius = 12.dp) else {}
        MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
    }
}
