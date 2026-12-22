package com.althaffoodcourt.waiter.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object AlthafColors {
    val NavyPrimary = Color(0xFF172947)
    val NavySecondary = Color(0xFF1B2E4C)
    val Background = Color(0xFFF5F7FA)
    val Surface = Color(0xFFFFFFFF)
    val Silver = Color(0xFFC7D2E2)
    val TextPrimary = Color(0xFF172947)
    val TextSecondary = Color(0xFF64748B)
    val Border = Color(0xFFDCE3EC)

    val Emerald = Color(0xFF059669)
    val EmeraldBg = Color(0xFFECFDF5)
    val Amber = Color(0xFFD97706)
    val AmberBg = Color(0xFFFFFBEB)
    val Sky = Color(0xFF0284C7)
    val SkyBg = Color(0xFFF0F9FF)
    val Indigo = Color(0xFF4338CA)
    val IndigoBg = Color(0xFFEEF2FF)
    val Crimson = Color(0xFFDC2626)
    val CrimsonBg = Color(0xFFFEF2F2)
}

private val WaiterColorScheme = lightColorScheme(
    primary = AlthafColors.NavyPrimary,
    onPrimary = Color.White,
    secondary = AlthafColors.NavySecondary,
    onSecondary = Color.White,
    background = AlthafColors.Background,
    onBackground = AlthafColors.TextPrimary,
    surface = AlthafColors.Surface,
    onSurface = AlthafColors.TextPrimary,
    surfaceVariant = Color(0xFFEEF2F7),
    onSurfaceVariant = AlthafColors.TextSecondary,
    outline = AlthafColors.Border,
    error = AlthafColors.Crimson,
    onError = Color.White,
)

@Composable
fun AlthafWaiterTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = WaiterColorScheme,
        content = content,
    )
}
