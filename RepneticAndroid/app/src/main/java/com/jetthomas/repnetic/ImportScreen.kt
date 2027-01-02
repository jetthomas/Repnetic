package com.jetthomas.repnetic

import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.OpenDocument
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewModelScope
import java.io.File
import java.io.IOException
import java.time.LocalDate
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

// Everything out

// The export of everything they've logged. It belongs to the app, not Account's page, so it goes on when they leave it
class Exporting(private val scope: CoroutineScope, private val app: Application, private val load: suspend ((Int, Int) -> Unit) -> WholeLog) {
    var isWorking by mutableStateOf(false)
        private set
    var percent by mutableStateOf<Int?>(null) // null: there's only one page
        private set
    var csv by mutableStateOf<String?>(null) // ready
        private set
    var error by mutableStateOf<ApiError?>(null)
        private set
    private var job: Job? = null

    fun start() {
        if (isWorking) return
        forget()
        isWorking = true
        job = scope.launch {
            try {
                val log = load { done, pages -> if (pages > 1) percent = min(99, 100 * done / pages) }
                csv = withContext(Dispatchers.Default) { "\uFEFF" + log.csv() } // the mark tells Excel it's UTF-8, so "Crème brûlée" stays readable
            } catch (e: ApiError) {
                error = e
            } finally {
                isWorking = false
                percent = null
            }
        }
    }

    // Closed, or logged out
    fun forget() {
        job?.cancel()
        isWorking = false
        csv = null
        error = null
        File(app.cacheDir, "shared").listFiles()?.filter { it.name.endsWith(".csv") }?.forEach { it.delete() }
    }
}

// Over whatever page they're on once it's done
@Composable
fun ExportSheet(exporting: Exporting) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val csv = exporting.csv
    val error = exporting.error
    if (csv == null && error == null) return
    val title = stringResource(R.string.export_data)
    FittedSheet(exporting::forget) { close ->
        if (csv != null) {
            SheetTitle(stringResource(R.string.export_ready), stringResource(R.string.export_ready_about))
            MainButton(stringResource(R.string.save_or_send_it), true, { scope.launch { context.shareFile("repnetic-export-${LocalDate.now()}.csv", "text/csv", title) { it.write(csv.toByteArray()) } } })
        } else {
            SheetTitle(stringResource(R.string.export_stopped), error?.text())
            MainButton(stringResource(R.string.try_again), true, { close(exporting::start) })
        }
        MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
    }
}

// Workouts in

@Serializable
private data class Batch(val workouts: List<SentWorkout>)

// What's being saved: `ms`, how long the last batch took
private data class Progress(val done: Int = 0, val sending: Int = 0, val total: Int = 1, val ms: Long = 1500)

// Workouts from another app's CSV file, or everything from Repnetic's own. They check which library exercise each name in
// it is, or skip it, then each workout is saved like a new one
@Composable
fun ImportScreen(session: Session, back: () -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    val member = LocalMember.current
    val scope = rememberCoroutineScope()
    var file by remember { mutableStateOf<CsvFile?>(null) }
    var choices by remember { mutableStateOf(emptyMap<String, LibraryExercise>()) } // without the skipped ones
    var unit by remember { mutableStateOf(member.settings.unit) }
    var picking by remember { mutableStateOf<String?>(null) }
    var progress by remember { mutableStateOf<Progress?>(null) }
    var shown by remember { mutableFloatStateOf(0f) } // the bar's percentage, which moves on while a batch is out
    var notice by rememberSaveable { mutableStateOf("") }
    var problem by rememberSaveable { mutableStateOf("") }

    fun read(uri: Uri) {
        problem = ""
        notice = ""
        scope.launch {
            try {
                val found = withContext(Dispatchers.IO) { CsvFile.read(context.contentResolver.openInputStream(uri)?.use { it.readBytes().decodeToString() }.orEmpty()) }
                if (found.workouts.isEmpty() && found.log?.isEmpty != false) throw CsvError(R.string.csv_empty)
                member.workouts.loadLibrary()
                choices = withContext(Dispatchers.Default) {
                    val ours = resources.openRawResource(R.raw.import_names).use { json.decodeFromString<Map<String, String>>(it.readBytes().decodeToString()) }
                    matchExercises(found.names.keys, member.workouts.library, ours)
                }
                unit = found.unit ?: member.settings.unit
                file = found
            } catch (e: CsvError) {
                problem = resources.getString(e.text, *e.args)
            } catch (e: ApiError) {
                problem = e.say(context)
            } catch (_: IOException) {
                problem = resources.getString(R.string.csv_unreadable)
            } catch (_: SecurityException) {
                problem = resources.getString(R.string.csv_unreadable)
            }
        }
    }
    val picker = rememberLauncherForActivityResult(OpenDocument()) { uri -> if (uri != null) read(uri) }

    // The session's scope: leaving the page doesn't stop it halfway
    fun save(chosen: CsvFile) = session.viewModelScope.launch {
        problem = ""
        shown = 0f
        progress = Progress()
        var done = 0
        var total = 0
        try {
            // Repnetic's own export may be of this very account, so only what's missing from it is saved
            val there = if (chosen.log == null) null else session.wholeLog()
            val fresh = if (there == null) chosen.workouts else chosen.newWorkouts(there)
            val log = if (there == null || chosen.log == null) null else NewLog(chosen.log, there)
            val ids = choices.mapValues { it.value.id }
            val now = System.currentTimeMillis()
            val todo = fresh.filter { it.start <= now }.mapNotNull { it.toSend(unit, ids, resources.getString(R.string.imported_workout)) } // the API refuses one in the future
            // A request each, and how many it saves. Workouts go 25 at a time, which is the API's limit
            val jobs = mutableListOf<Pair<Int, suspend () -> Unit>>()
            todo.chunked(25).forEach { batch -> jobs += batch.size to { session.send("POST", "/workouts/import", json.encodeToString(Batch(batch))) } }
            log?.food?.forEach { jobs += it.foods.size to { session.send("POST", "/me/food/many", json.encodeToString(WaitingFoods.Body(it.date, it.meal, it.foods))) } }
            log?.bodyWeights?.forEach { jobs += 1 to { session.send("PUT", "/me/weights", json.encodeToString(it)) } }
            log?.water?.forEach { jobs += 1 to { session.send("PUT", "/me/water", json.encodeToString(it)) } }
            log?.measurements?.forEach { jobs += 1 to { session.send("PUT", "/me/measurements", json.encodeToString(it)) } }
            total = jobs.sumOf { it.first }
            var ms = 1500L
            for ((saves, send) in jobs) {
                progress = Progress(done, saves, total, ms)
                val started = System.currentTimeMillis()
                send()
                done += saves
                ms = max(200, System.currentTimeMillis() - started)
            }
            shown = 100f
            delay(300) // so the bar is seen to finish
            notice = if (log == null) resources.getQuantityString(R.plurals.import_done, todo.size, todo.size) else {
                val added = counted(context, todo.size, log.food.sumOf { it.foods.size }, log.bodyWeights.size, log.water.size, log.measurements.size)
                val same = log.there + chosen.workouts.size - fresh.size
                listOfNotNull(
                    if (added.isEmpty()) resources.getString(R.string.nothing_new) else resources.getString(R.string.import_added, added),
                    if (same == 0) null else resources.getString(R.string.import_same, same), if (log.old == 0) null else resources.getString(R.string.import_old, log.old),
                ).joinToString(" ")
            }
            file = null
        } catch (e: ApiError) {
            problem = e.say(context).let { if (total == 0) it else resources.getString(R.string.import_stopped, done, total, it) }
        } finally {
            progress = null
        }
        if (done > 0) member.workouts.reload()
    }

    // A batch takes a moment, so the bar moves on at a steady pace meanwhile, and stops just short of its end
    LaunchedEffect(progress) {
        val now = progress ?: return@LaunchedEffect
        val saved = 100f * now.done / now.total
        val aim = 100f * (now.done + 0.95f * now.sending) / now.total
        shown = max(shown, saved)
        while (shown < aim) {
            delay(100)
            shown = max(shown, min(aim, shown + (aim - saved) * 100 / now.ms))
        }
    }
    if (progress != null) {
        val view = LocalView.current
        DisposableEffect(view) { // a phone that locks may stop it
            view.keepScreenOn = true
            onDispose { view.keepScreenOn = false }
        }
    }

    SubPage(R.string.import_workouts, back, R.string.back_to_workouts) {
        val open = file
        if (open == null) {
            Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(16.dp)) {
                if (notice.isNotEmpty()) Text(notice, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.ink, style = archivo(15, 500))
                Text(stringResource(R.string.choose_csv), color = colours.ink, style = archivo(15))
                if (problem.isNotEmpty()) WrongText(problem, 14)
                MainButton(stringResource(R.string.choose_file), true, {
                    try {
                        picker.launch(arrayOf("text/*", "application/csv", "application/vnd.ms-excel", "application/octet-stream")) // file apps don't agree on what a CSV is
                    } catch (_: ActivityNotFoundException) {
                        problem = resources.getString(R.string.no_file_app)
                    }
                })
            }
            ImportHelp()
            return@SubPage
        }
        // Ones with no match first: they're the ones to look at
        val names = open.names.entries.sortedWith(compareBy({ it.key in choices }, { -it.value }, { it.key }))
        val unmatched = names.count { it.key !in choices }
        Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(about(context, open), color = colours.ink, style = archivo(16, 600))
                if (problem.isNotEmpty()) WrongText(problem, 14)
                else if (open.skipped > 0) Text(pluralStringResource(R.plurals.sets_without_reps, open.skipped, open.skipped), color = colours.quiet, style = archivo(14))
            }
            if (open.unit == null) Labelled(R.string.weights_are_in) { Segmented(WeightUnit.entries.map { it to it.name }, unit) { if (progress == null) unit = it } }
        }
        if (names.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                if (unmatched == 0) stringResource(R.string.exercises) else stringResource(R.string.exercises_to_pick, unmatched), Modifier.padding(start = 4.dp, top = 8.dp), colours.quiet, style = archivo(14, 600),
            )
            RowsCard(names.map { (name, sets) ->
                {
                    val exercise = choices[name]
                    val count = pluralStringResource(R.plurals.sets, sets, sets)
                    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(start = 20.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        RowWords(name, if (exercise == null) stringResource(R.string.skipped_as, count) else stringResource(R.string.saved_as, exercise.name, count), Modifier.weight(1f))
                        SmallButton(stringResource(if (exercise == null) R.string.pick else R.string.change), said = stringResource(R.string.pick_for, name), enabled = progress == null) { picking = name }
                        if (exercise != null) SmallButton(stringResource(R.string.skip), colours.quiet, stringResource(R.string.skip_named, name), progress == null) { choices = choices - name }
                    }
                }
            })
        }
        if (progress != null) Box(Modifier.fillMaxWidth().clip(CircleShape).background(colours.muted).heightIn(min = 52.dp), Alignment.Center) {
            Box(Modifier.matchParentSize()) { Box(Modifier.fillMaxWidth(shown / 100).heightIn(min = 52.dp).background(plateRed)) }
            Text(stringResource(R.string.saving_percent, shown.toInt()), color = colours.ink, style = archivo(16, 600).figures())
        } else SideBySide({
            MainButton(stringResource(R.string.cancel), true, {
                file = null
                problem = ""
            }, outline = true)
        }) { MainButton(stringResource(R.string.import_word), true, { save(open) }) }
    }
    picking?.let { name ->
        ExercisePicker(stringResource(R.string.save_as, name), stringResource(R.string.save_as_this), { picking = null }) {
            choices = choices + (name to it)
            picking = null
        }
    }
}

private val CsvFile.Log.isEmpty get() = food.isEmpty() && bodyWeights.isEmpty() && water.isEmpty() && measurements.isEmpty()

private fun ApiError.say(context: Context) = message ?: context.getString(if (status == null) R.string.no_connection else if (status >= 500) R.string.server_down else R.string.went_wrong)

// "85 foods, 1 weigh-in": without the ones there are none of
private fun counted(context: Context, workouts: Int, foods: Int, weights: Int, water: Int, tapes: Int) = listOf(
    R.plurals.count_workouts to workouts, R.plurals.count_foods to foods, R.plurals.count_weigh_ins to weights, R.plurals.count_water to water, R.plurals.count_tapes to tapes,
).filter { it.second > 0 }.joinToString { (text, n) -> context.resources.getQuantityString(text, n, n) }

private fun about(context: Context, file: CsvFile): String {
    val more = file.log?.let { counted(context, 0, it.food.size, it.bodyWeights.size, it.water.size, it.measurements.size) }.orEmpty()
    val first = file.workouts.firstOrNull() ?: return "$more."
    val all = context.getString(R.string.workouts_from_to, counted(context, file.workouts.size, 0, 0, 0, 0), dayOf(first.start).short, dayOf(file.workouts.last().start).short)
    return if (more.isEmpty()) all else "$all ${context.getString(R.string.also_more, more)}"
}

@Composable
private fun ImportHelp() = Column(Modifier.panel().clip(RoundedCornerShape(16.dp))) {
    var shows by rememberSaveable { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button) { shows = !shows }.heightIn(min = 56.dp).padding(horizontal = 20.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
    ) {
        Text(stringResource(R.string.csv_help), Modifier.weight(1f), colours.ink, style = archivo(16, 500))
        Text(stringResource(if (shows) R.string.hide else R.string.show), color = colours.quiet, style = archivo(14))
    }
    if (shows) Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 4.dp, bottom = 18.dp), Arrangement.spacedBy(14.dp)) {
        Text(stringResource(R.string.csv_help_1), color = colours.quiet, style = archivo(14))
        Box(Modifier.group().horizontalScroll(rememberScrollState()).padding(12.dp)) {
            Text(CsvFile.EXAMPLE, color = colours.ink, softWrap = false, style = archivo(12).copy(fontFamily = FontFamily.Monospace))
        }
        for (text in listOf(R.string.csv_help_2, R.string.csv_help_3, R.string.csv_help_4, R.string.csv_help_5)) Text(stringResource(text), color = colours.quiet, style = archivo(14))
    }
}
