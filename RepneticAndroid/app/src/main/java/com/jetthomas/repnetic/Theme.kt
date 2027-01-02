package com.jetthomas.repnetic

import android.app.UiModeManager
import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.min

// The website's colours (gym-web/src/index.css), light and dark. They follow the phone until one is picked in Account
data class Colours(
    val page: Color, val card: Color, val inset: Color, val ink: Color, val onInk: Color, val quiet: Color,
    val cardEdge: Color, val fieldEdge: Color, val wrong: Color, val right: Color, val plates: List<Color>,
    val isDark: Boolean, val muted: Color, val redText: Color, val hero: Color, val heroEdge: Color, val bar: Color, val barEdge: Color, val barPicked: Color,
)

private val dark = Colours(
    isDark = true,
    page = Color(0xFF000000), card = Color(0xFF18191B), inset = Color(0xFF0E0F10), ink = Color(0xFFF4F4F1),
    onInk = Color(0xFF18191B), quiet = Color(0xFFA3A29C), cardEdge = Color(0x1AFFFFFF), fieldEdge = Color(0x59FFFFFF),
    wrong = Color(0xFFFD7468), right = Color(0xFF56D57B), plates = listOf(Color(0xFFD9302B), Color(0xFF5B8FEA), Color(0xFFF0C419), Color(0xFF2E9D57)),
    muted = Color(0xFF2A2C2F), redText = Color(0xFFFF8A84), hero = Color(0xFF202124), heroEdge = Color(0x26FFFFFF), bar = Color(0xF5202123), barEdge = Color(0x2EFFFFFF), barPicked = Color(0xFF3A3C3F),
)
private val light = Colours(
    isDark = false,
    page = Color(0xFFF4F4F1), card = Color(0xFFFFFFFF), inset = Color(0xFFFAFAF8), ink = Color(0xFF18191B),
    onInk = Color(0xFFF4F4F1), quiet = Color(0xFF64635E), cardEdge = Color(0x1A000000), fieldEdge = Color(0x73000000),
    wrong = Color(0xFFC51E21), right = Color(0xFF007F35), plates = listOf(Color(0xFFD9302B), Color(0xFF2560C8), Color(0xFF8A6A00), Color(0xFF23824A)),
    muted = Color(0xFFE8E8E4), redText = Color(0xFFB0241F), hero = Color(0xFFFFFFFF), heroEdge = Color(0x1A000000), bar = Color(0xF5FFFFFF), barEdge = Color(0x1F000000), barPicked = Color(0xFFE8E8E4),
)

private val LocalColours = staticCompositionLocalOf { dark }
val colours: Colours @Composable get() = LocalColours.current

@Composable
fun RepneticTheme(look: String, content: @Composable () -> Unit) {
    val isDark = if (look.isEmpty()) isSystemInDarkTheme() else look == "dark"
    // As on the website while the phone's contrast is turned up
    val strong = Build.VERSION.SDK_INT >= 34 && LocalContext.current.getSystemService(UiModeManager::class.java).contrast >= 0.5f
    val c = (if (isDark) dark else light).let {
        if (!strong) it else if (isDark) it.copy(quiet = Color(0xFFC9C8C2), cardEdge = Color(0x4DFFFFFF)) else it.copy(quiet = Color(0xFF4A4945), cardEdge = Color(0x4D000000))
    }
    // Material's own parts: the cursor, the ripple, the tick box
    val scheme = (if (isDark) darkColorScheme() else lightColorScheme()).copy(
        primary = c.ink, onPrimary = c.onInk, background = c.page, surface = c.card, onSurface = c.ink, onSurfaceVariant = c.quiet,
        surfaceContainer = c.card, surfaceContainerHigh = c.card, surfaceContainerLow = c.card,
    )
    CompositionLocalProvider(LocalColours provides c) { MaterialTheme(scheme, content = content) }
}

// Archivo, the website's font: one file holding every weight and width
fun archivo(size: Int, weight: Int = 400, width: Float = 100f) = TextStyle(
    fontFamily = FontFamily(
        Font(
            R.font.archivo,
            FontWeight(weight),
            variationSettings = FontVariation.Settings(FontVariation.weight(weight), FontVariation.width(width)),
        ),
    ),
    fontWeight = FontWeight(weight),
    fontSize = size.sp,
    lineHeight = (size * if (size > 24) 1.1 else 1.4).sp,
)

// The logo and name
@Composable
fun Brand() {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Image(painterResource(R.drawable.logo), null, Modifier.size(36.dp))
        Text(stringResource(R.string.app_name), color = colours.ink, style = archivo(16, 800))
    }
}

// The main button of a form, or an outline of the same size for one beside it. red: starts a workout, or does what
// can't be undone. Both: an outline with red words
@Composable
fun MainButton(text: String, enabled: Boolean, onClick: () -> Unit, outline: Boolean = false, red: Boolean = false, icon: @Composable () -> Unit = {}) {
    val back = if (outline) Color.Transparent else if (red) plateRed else colours.ink
    val front = if (outline) (if (red) colours.wrong else colours.ink) else if (red) Color.White else colours.onInk
    Button(
        onClick,
        Modifier.fillMaxWidth().heightIn(min = 52.dp),
        enabled,
        colors = ButtonDefaults.buttonColors(
            containerColor = back,
            contentColor = front,
            disabledContainerColor = if (outline) back else back.copy(alpha = 0.5f),
            disabledContentColor = if (outline) front.copy(alpha = 0.5f) else front,
        ),
        border = if (outline) BorderStroke(1.dp, colours.fieldEdge) else null,
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
    ) {
        icon()
        Text(text, textAlign = TextAlign.Center, style = archivo(16, 600))
    }
}

// A quieter button that reads as a line of text
@Composable
fun QuietButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, quiet: Boolean = false, onClick: () -> Unit) {
    val colour = if (quiet) colours.quiet else colours.ink
    TextButton(onClick, modifier.heightIn(min = 48.dp), enabled, colors = ButtonDefaults.textButtonColors(contentColor = colour)) {
        Text(text, textAlign = TextAlign.Center, style = archivo(15, if (quiet) 500 else 400))
    }
}

val plateRed = Color(0xFFD9302B)

// A card
@Composable
fun Modifier.panel(): Modifier {
    val shape = RoundedCornerShape(16.dp)
    return fillMaxWidth().background(colours.card, shape).border(1.dp, colours.cardEdge, shape)
}

// The one card that stands out on a page
@Composable
fun Modifier.hero(): Modifier {
    val shape = RoundedCornerShape(16.dp)
    val soft = Color.Black.copy(alpha = 0.35f)
    return fillMaxWidth().shadow(if (colours.hero == Color.White) 6.dp else 0.dp, shape, ambientColor = soft, spotColor = soft).background(colours.hero, shape)
        .border(1.dp, colours.heroEdge, shape)
}

// Figures of one width, so a number doesn't jump about as it counts
fun TextStyle.figures() = copy(fontFeatureSettings = "tnum")

// A smaller button beside or inside something: red for starting, tinted in a list, filled for what its row is for, else an
// outline. end: after its words
enum class Pill { Red, Tint, Filled, Outline }

@Composable
fun PillButton(
    text: String, onClick: () -> Unit, modifier: Modifier = Modifier, look: Pill = Pill.Outline, enabled: Boolean = true,
    icon: @Composable () -> Unit = {}, end: @Composable () -> Unit = {},
) {
    val back = when (look) {
        Pill.Red -> plateRed
        Pill.Tint -> plateRed.copy(alpha = 0.16f)
        Pill.Filled -> colours.ink
        Pill.Outline -> Color.Transparent
    }
    val front = when (look) {
        Pill.Red -> Color.White
        Pill.Tint -> colours.redText
        Pill.Filled -> colours.onInk
        Pill.Outline -> colours.ink
    }
    Button(
        onClick, modifier.heightIn(min = 48.dp).alpha(if (enabled) 1f else 0.5f), enabled,
        colors = ButtonDefaults.buttonColors(back, front, back, front),
        border = if (look == Pill.Outline) BorderStroke(1.dp, colours.fieldEdge) else null,
        contentPadding = PaddingValues(horizontal = 20.dp),
    ) {
        icon()
        Text(text, style = archivo(15, 600))
        end()
    }
}

// A box to type in, with no label of its own. clean: what of the text to keep, null to refuse it
@Composable
fun TextBox(
    value: String, label: String, clean: (String) -> String?, onChange: (String) -> Unit, modifier: Modifier = Modifier,
    hint: String = "", style: TextStyle = archivo(16), keyboard: KeyboardOptions = KeyboardOptions.Default, lines: Int = 1,
    wrong: Boolean = false, plainLook: Boolean = false, onFocus: (Boolean) -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    val keys = LocalFocusManager.current
    val shape = RoundedCornerShape(8.dp)
    val middle = style.textAlign == TextAlign.Center
    BasicTextField(
        value, { typed -> clean(typed)?.let { if (it != value) onChange(it) } },
        modifier.onFocusChanged {
            if (it.isFocused != focused) onFocus(it.isFocused)
            focused = it.isFocused
        }.semantics { contentDescription = label },
        textStyle = style.copy(color = colours.ink),
        cursorBrush = SolidColor(colours.ink),
        singleLine = lines == 1,
        minLines = lines,
        keyboardOptions = if (lines == 1 && keyboard.imeAction == ImeAction.Unspecified) keyboard.copy(imeAction = ImeAction.Done) else keyboard,
        keyboardActions = KeyboardActions(onDone = { keys.clearFocus() }),
    ) { input ->
        val edge = if (wrong) colours.wrong else if (focused) colours.ink else colours.fieldEdge
        Box(
            if (plainLook) Modifier else Modifier.heightIn(min = 48.dp).background(colours.inset, shape).border(if (focused) 2.dp else 1.dp, edge, shape)
                .padding(horizontal = if (middle) 4.dp else 12.dp, vertical = 12.dp),
            if (lines > 1) Alignment.TopCenter else Alignment.Center,
        ) {
            if (value.isEmpty()) Text(hint, Modifier.fillMaxWidth(), color = colours.quiet, maxLines = 1, overflow = TextOverflow.Ellipsis, style = style)
            Box(Modifier.fillMaxWidth(), propagateMinConstraints = true) { input() }
        }
    }
}
