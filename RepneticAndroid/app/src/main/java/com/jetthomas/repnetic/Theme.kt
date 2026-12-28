package com.jetthomas.repnetic

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// The website's colours (gym-web/src/index.css), light and dark. They follow the phone
class Colours(
    val page: Color, val card: Color, val inset: Color, val ink: Color, val onInk: Color, val quiet: Color,
    val cardEdge: Color, val fieldEdge: Color, val wrong: Color, val plates: List<Color>,
)

private val dark = Colours(
    page = Color(0xFF000000), card = Color(0xFF18191B), inset = Color(0xFF0E0F10), ink = Color(0xFFF4F4F1),
    onInk = Color(0xFF18191B), quiet = Color(0xFFA3A29C), cardEdge = Color(0x1AFFFFFF), fieldEdge = Color(0x59FFFFFF),
    wrong = Color(0xFFFD7468), plates = listOf(Color(0xFFD9302B), Color(0xFF5B8FEA), Color(0xFFF0C419), Color(0xFF2E9D57)),
)
private val light = Colours(
    page = Color(0xFFF4F4F1), card = Color(0xFFFFFFFF), inset = Color(0xFFFAFAF8), ink = Color(0xFF18191B),
    onInk = Color(0xFFF4F4F1), quiet = Color(0xFF64635E), cardEdge = Color(0x1A000000), fieldEdge = Color(0x73000000),
    wrong = Color(0xFFC51E21), plates = listOf(Color(0xFFD9302B), Color(0xFF2560C8), Color(0xFF8A6A00), Color(0xFF23824A)),
)

private val LocalColours = staticCompositionLocalOf { dark }
val colours: Colours @Composable get() = LocalColours.current

@Composable
fun RepneticTheme(content: @Composable () -> Unit) {
    val isDark = isSystemInDarkTheme()
    val c = if (isDark) dark else light
    // Material's own parts: the cursor, the ripple, the tick box
    val scheme = (if (isDark) darkColorScheme() else lightColorScheme())
        .copy(primary = c.ink, onPrimary = c.onInk, background = c.page, surface = c.card, onSurface = c.ink)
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

// The main button of a form, or an outline of the same size for one beside it
@Composable
fun MainButton(text: String, enabled: Boolean, onClick: () -> Unit, outline: Boolean = false, icon: @Composable () -> Unit = {}) {
    val back = if (outline) Color.Transparent else colours.ink
    val front = if (outline) colours.ink else colours.onInk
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
    ) {
        icon()
        Text(text, textAlign = TextAlign.Center, style = archivo(16, 600))
    }
}

// A quieter button that reads as a line of text
@Composable
fun QuietButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, onClick: () -> Unit) {
    TextButton(onClick, modifier, enabled, colors = ButtonDefaults.textButtonColors(contentColor = colours.ink)) {
        Text(text, textAlign = TextAlign.Center, style = archivo(15))
    }
}
