package com.jetthomas.repnetic

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.material3.VerticalDivider
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.time.LocalDate
import kotlin.math.abs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Export image: a day's calories, or a workout, as a picture to share. Laid out like the website's (.share-card in
// index.css), 1080 wide and at least 1350 tall, taller if there's a lot in it

// Draws a card only into the picture, at 3 pixels a dp and one text size, so it's the same from every phone
@Composable
fun OffScreen(layer: GraphicsLayer, size: Constraints, card: @Composable () -> Unit) = CompositionLocalProvider(LocalDensity provides Density(3f, 1f)) {
    Box(Modifier.clearAndSetSemantics {}.layout { what, _ ->
        val drawn = what.measure(size)
        layout(0, 0) { drawn.place(0, 0) }
    }.drawWithContent { layer.record { this@drawWithContent.drawContent() } }, propagateMinConstraints = true) { card() }
}

// Makes the picture and opens the phone's share sheet. done: whether it could
@Composable
fun ExportImage(name: String, title: String, done: (Boolean) -> Unit, card: @Composable () -> Unit) {
    val context = LocalContext.current
    val layer = rememberGraphicsLayer()
    OffScreen(layer, Constraints(1080, 1080, 1350), card)
    LaunchedEffect(Unit) {
        repeat(2) { withFrameNanos {} } // once it has been drawn
        done(try {
            context.share(layer.toImageBitmap().asAndroidBitmap(), name.fileName, title)
            true
        } catch (_: IOException) { // the phone is full
            false
        })
    }
}

private val String.fileName get() = lowercase().replace(Regex("[^\\p{L}\\p{N}]+"), "-").trim('-').ifEmpty { "workout" }

suspend fun Context.share(picture: Bitmap, name: String, title: String) = shareFile("$name.png", "image/png", title) { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }

suspend fun Context.shareFile(name: String, type: String, title: String, write: (OutputStream) -> Unit) {
    val file = withContext(Dispatchers.IO) { File(cacheDir, "shared").apply { mkdirs() }.resolve(name).apply { outputStream().use(write) } }
    val at = FileProvider.getUriForFile(this, "$packageName.files", file)
    val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, at).putExtra(Intent.EXTRA_TITLE, title)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newRawUri(title, at) // for the small picture on the share sheet
    startActivity(Intent.createChooser(send, title))
}

@Composable
fun CaloriesPicture(date: LocalDate, foods: List<DayFood>, target: Targets?) {
    @Composable
    fun kcal(n: Double) = stringResource(R.string.kcal_count, whole(n))

    @Composable
    fun line(name: String, amount: Double, weight: Int, modifier: Modifier) = Row(modifier, Arrangement.spacedBy(12.dp)) {
        Text(name, Modifier.weight(1f).alignByBaseline(), colours.ink, style = archivo(13, weight))
        Text(kcal(amount), Modifier.alignByBaseline(), colours.quiet, style = archivo(13).figures())
    }
    val all = foods.map { it.food }
    val eaten = all.total { it.kcal }
    ShareCard(date, stringResource(R.string.calories), listOfNotNull(
        stringResource(R.string.eaten) to kcal(eaten),
        target?.let { stringResource(R.string.goal) to kcal(it.kcal.toDouble()) },
        target?.let { stringResource(if (eaten > it.kcal) R.string.over_goal else R.string.left_to_eat) to kcal(abs(it.kcal - eaten)) },
    )) {
        MacroMeters(all, target)
        for (meal in Meal.entries) {
            val here = foods.filter { it.meal == meal }.map { it.food }
            if (here.isNotEmpty()) Column {
                line(stringResource(meal.title), here.total { it.kcal }, 600, Modifier.padding(bottom = 6.dp))
                here.forEach {
                    HorizontalDivider(color = colours.cardEdge)
                    line(it.name, it.kcal, 400, Modifier.padding(vertical = 6.dp))
                }
            }
        }
    }
}

// library: empty when there's no signal, so no body
@Composable
fun WorkoutPicture(workout: WorkoutDetail, library: List<LibraryExercise>) {
    val unit = LocalMember.current.settings.unit
    val shades = workout.shades(library)
    val bodyWeight = stringResource(R.string.body_weight_short)
    ShareCard(dayOf(workout.date), workout.name, workout.figures(unit)) {
        if (shades.isNotEmpty()) BodyMap(shades, height = 200, cut = colours.page)
        for (exercise in workout.exercises) {
            val sets = exercise.sets.filter { it.type != SetType.Warmup } // left out, as they are in the volume
            if (sets.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(exercise.name, color = colours.ink, style = archivo(13, 600))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (set in sets) Row(
                        Modifier.background(colours.card, CircleShape).border(1.dp, colours.cardEdge, CircleShape).padding(horizontal = 10.dp, vertical = 4.dp), Arrangement.spacedBy(6.dp),
                    ) {
                        set.type?.let { Text(stringResource(it.title), color = colours.quiet, style = archivo(12)) }
                        set.side?.let { Text(stringResource(if (it == "L") R.string.left else R.string.right), color = colours.quiet, style = archivo(12)) }
                        Text(set.short(unit, bodyWeight), color = colours.ink, style = archivo(12).figures())
                    }
                }
            }
        }
    }
}

@Composable
fun WorkoutDetail.figures(unit: WeightUnit) = listOf(
    stringResource(R.string.duration) to (durationSec?.let { length(it) } ?: "–"),
    stringResource(R.string.sets_label) to "$sets",
    stringResource(R.string.volume) to "${whole(unit.fromKg(volumeKg))} $unit",
)

// The muscles worked: full where an exercise aims at them, dimmer where it only helps
fun WorkoutDetail.shades(library: List<LibraryExercise>): Map<String, Float> {
    val worked = exercises.filter { e -> e.sets.any { it.type != SetType.Warmup } }.mapNotNull { e -> library.find { it.id == e.exerciseId } }
    return worked.flatMap { it.secondaryMuscles }.associateWith { 0.4f } + worked.flatMap { it.primaryMuscles }.associateWith { 1f }
}

// "80 kg × 8", or "BW + 10 kg × 8" on a bodyweight set: what lifters write
fun SentSet.short(unit: WeightUnit, bodyWeight: String): String {
    val weight = "${plain(unit.fromKg(weightKg))} $unit"
    return "${if (bodyWeightKg == null) weight else if (weightKg > 0) "$bodyWeight + $weight" else bodyWeight} × $reps"
}

@Composable
private fun ShareCard(date: LocalDate, title: String, stats: List<Pair<String, String>>, content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.background(colours.page).padding(24.dp), Arrangement.spacedBy(20.dp)) {
        // With the one over the foot, a short card's words sit in the middle of it
        Spacer(Modifier.weight(1f))
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(date.text("EEEEdMMMMy"), color = colours.quiet, style = archivo(12))
            Text(title, color = colours.ink, style = archivo(30, 800, 75f))
        }
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            HorizontalDivider(color = colours.cardEdge)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                stats.forEachIndexed { i, (name, value) ->
                    if (i > 0) VerticalDivider(Modifier.height(40.dp), color = colours.cardEdge)
                    Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                        Text(name, color = colours.quiet, style = archivo(12))
                        Text(value, color = colours.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, style = archivo(20, 700, 75f).figures())
                    }
                }
            }
            HorizontalDivider(color = colours.cardEdge)
        }
        content()
        Spacer(Modifier.weight(1f))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.logo), null, Modifier.size(24.dp))
            Text(stringResource(R.string.app_name), Modifier.weight(1f), colours.ink, style = archivo(14, 800))
            Text("repnetic.app", color = colours.quiet, style = archivo(12))
        }
    }
