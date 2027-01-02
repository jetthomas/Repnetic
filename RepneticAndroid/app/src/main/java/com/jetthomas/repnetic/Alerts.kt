package com.jetthomas.repnetic

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

// What the phone says by itself: reminders to train and to weigh in, and a rest that's over. All set on this phone, and
// none until the member turns one on in Account, which is when Android asks them to allow notifications
object Alerts {
    enum class Kind { Train, Weigh, Rest }

    const val KIND = "alert" // what a tapped one opens, in the intent
    var showsRest = false // the workout is on screen, and says so itself

    // The next time for one at `minutes` after midnight on `days` ("135" is Monday, Wednesday and Friday). Not today once
    // it's done
    fun next(days: String, minutes: Int, isDone: Boolean, now: LocalDateTime): LocalDateTime? = (0L..7L).map { now.toLocalDate().plusDays(it) }
        .filter { "${it.dayOfWeek.value}" in days && !(isDone && it == now.toLocalDate()) }
        .map { it.atTime(minutes / 60, minutes % 60) }.firstOrNull { it > now }

    fun set(context: Context, settings: Settings) {
        val now = LocalDateTime.now()
        val today = "${now.toLocalDate()}"
        set(context, Kind.Train, if (settings.remindsTrain) next(settings.trainDays, settings.trainAt, settings.trainedOn == today, now) else null)
        set(context, Kind.Weigh, if (settings.remindsWeigh) next("1234567", settings.weighAt, settings.weighedOn == today, now) else null)
    }

    // To the second, or it's no use for a rest: Android asks the member to allow that too. A reminder can be a few minutes late
    private fun set(context: Context, kind: Kind, at: LocalDateTime?) = at(context, kind, at?.atZone(ZoneId.systemDefault())?.toInstant()?.toEpochMilli(), exact = false)
    fun rest(context: Context, settings: Settings, ends: Long?) = at(context, Kind.Rest, ends?.takeIf { settings.tellsRest && it > System.currentTimeMillis() }, canBeExact(context))

    private fun at(context: Context, kind: Kind, ms: Long?, exact: Boolean) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val fire = PendingIntent.getBroadcast(
            context, kind.ordinal, Intent(context, AlertReceiver::class.java).putExtra(KIND, kind.name), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarms.cancel(fire)
        if (ms == null) return
        try {
            if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, fire) else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, fire)
        } catch (_: SecurityException) { // taken back in Settings a moment ago
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, ms, fire)
        }
    }

    // Logged out: nothing more for whoever it was
    fun forget(context: Context) {
        Kind.entries.forEach { at(context, it, null, exact = false) }
        NotificationManagerCompat.from(context).cancelAll()
    }

    fun canNotify(context: Context) = NotificationManagerCompat.from(context).areNotificationsEnabled()
    fun canBeExact(context: Context) = Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    fun show(context: Context, kind: Kind, title: String, text: String) {
        val isRest = kind == Kind.Rest
        val channel = if (isRest) "rest" else "reminders"
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(channel, context.getString(if (isRest) R.string.rest_alerts else R.string.reminders), if (isRest) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT),
        )
        val open = Intent(context, MainActivity::class.java).putExtra(KIND, kind.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val note = NotificationCompat.Builder(context, channel).setSmallIcon(R.drawable.dumbbell).setColor(0xFFD9302B.toInt()).setContentTitle(title).setContentText(text)
            .setCategory(if (isRest) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_REMINDER).setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, kind.ordinal, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)).build()
        if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            NotificationManagerCompat.from(context).notify(kind.ordinal, note)
        }
    }
}

// An alarm went off, or the phone restarted or changed its clock, which drops or moves them
class AlertReceiver : BroadcastReceiver() {
    override fun onReceive(base: Context, intent: Intent) {
        val context = Words.context(base)
        val settings = Settings(context)
        val today = "${LocalDate.now()}"
        when (intent.getStringExtra(Alerts.KIND)?.let(Alerts.Kind::valueOf)) {
            Alerts.Kind.Train -> if (settings.trainedOn != today) {
                val next = settings.nextRoutine
                Alerts.show(context, Alerts.Kind.Train, context.getString(R.string.time_to_train), if (next.isEmpty()) context.getString(R.string.tap_to_start) else context.getString(R.string.is_next, next))
            }
            Alerts.Kind.Weigh -> if (settings.weighedOn != today) Alerts.show(context, Alerts.Kind.Weigh, context.getString(R.string.time_to_weigh), context.getString(R.string.tap_to_weigh))
            Alerts.Kind.Rest -> {
                if (!Alerts.showsRest) Alerts.show(context, Alerts.Kind.Rest, context.getString(R.string.rest_over_title), context.getString(R.string.next_set))
                return
            }
            null -> {}
        }
        if (settings.isLoggedIn) Alerts.set(context, settings)
    }
}

// Keeps the reminders in step with the settings and with what's been done today
@Composable
fun KeepReminders() {
    val context = LocalContext.current
    val member = LocalMember.current
    val settings = member.settings
    val workouts = member.workouts
    val trained = workouts.trainedToday
    val weighed = member.stats.weights?.lastOrNull()?.date == "${LocalDate.now()}"
    val next = nextRoutine(workouts.routines.orEmpty(), workouts.history.orEmpty())?.first?.name.orEmpty()
    LaunchedEffect(trained, weighed, next, listOf(settings.remindsTrain, settings.trainDays, settings.trainAt, settings.remindsWeigh, settings.weighAt)) {
        val today = "${LocalDate.now()}"
        settings.isLoggedIn = true
        settings.trainedOn = if (trained) today else ""
        if (weighed) settings.weighedOn = today
        settings.nextRoutine = next
        Alerts.set(context, settings)
    }
    LaunchedEffect(settings.remindsWeigh) { if (settings.remindsWeigh) fails(member.stats::loadWeights) } // one on another device counts
}
