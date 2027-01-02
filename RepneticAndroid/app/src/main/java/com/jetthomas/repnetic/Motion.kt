package com.jetthomas.repnetic

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer

// All of it changes at once with the phone's animations off, which Compose sees to itself

// Presses in to `first`, swells to `second` and settles, each time `on` turns true
@Composable
fun Modifier.bounces(on: Boolean, first: Float = 0.8f, second: Float = 1.14f): Modifier {
    val size = remember { Animatable(1f) }
    var was by remember { mutableStateOf(on) }
    LaunchedEffect(on) {
        val turned = on && !was
        was = on
        if (turned) size.animateTo(1f, keyframes {
            durationMillis = 380
            first at 60
            second at 200
        }) else size.snapTo(1f)
    }
    return graphicsLayer {
        scaleX = size.value
        scaleY = size.value
    }
}

// How much of its part a ring or bar draws
val LocalFilled = staticCompositionLocalOf<() -> Float> { { 1f } }

private val seen = mutableSetOf<TabName>()

// Rings and bars in it fill from nothing the first time there's something to show on `tab` after the app opens. Later
// only their changes move
@Composable
fun FillsOnce(tab: TabName, ready: Boolean, content: @Composable () -> Unit) {
    val filled = remember { Animatable(if (tab in seen) 1f else 0f) }
    LaunchedEffect(ready) {
        if (!ready) return@LaunchedEffect
        seen += tab
        filled.animateTo(1f, tween(600, easing = CubicBezierEasing(0.3f, 0.1f, 0.2f, 1f)))
    }
    CompositionLocalProvider(LocalFilled provides remember { { filled.value } }, content)
}
