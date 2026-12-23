package com.althaffoodcourt.chef.data

import androidx.compose.runtime.Immutable
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap

@Immutable
data class ChefUser(
    val id: String,
    val adminId: String,
    val name: String,
    val role: String,
)

/**
 * Strictly scoped kitchen dish item:
 * Holds ONLY dish name, quantity, preparation status, and timestamps.
 * Never stores prices, totals, tax, discounts, or internal product codes.
 */
@Immutable
data class KitchenItem(
    val itemId: String,
    val itemIndex: Int,
    val productName: String,
    val quantity: Int,
    val itemStatus: String,
    val servedQuantity: Int,
    val confirmedAt: String?,
    val preparingAt: String?,
    val kitchenReadyAt: String?,
    val servedAt: String?,
)

/**
 * Strictly scoped kitchen order card:
 * Holds ONLY order code, waiter identity, items, and server timestamps.
 * Never stores table numbers, customer info, totals, or payment details.
 */
@Immutable
data class KitchenOrder(
    val id: String,
    val orderCode: String,
    val orderType: String,
    val orderStatus: String,
    val assignedWaiterId: String,
    val assignedWaiterName: String,
    val submittedByRole: String,
    val submittedAt: String?,
    val adminReceivedAt: String?,
    val acceptedAt: String?,
    val kitchenSentAt: String?,
    val chefReceivedAt: String?,
    val preparingAt: String?,
    val readyAt: String?,
    val createdAt: String?,
)

@Immutable
data class ServerHealthInfo(
    val ok: Boolean,
    val dbConnected: Boolean,
    val status: String,
    val message: String,
    val serverNowMs: Long?,
    val latencyMs: Long,
)

enum class SocketConnState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    ERROR,
}

object ServerTimeUtils {
    private val isoCache = ConcurrentHashMap<String, Long>(256)
    private val clockCache = ConcurrentHashMap<String, String>(256)
    private val clockFmt = ThreadLocal.withInitial {
        SimpleDateFormat("hh:mm:ss a", Locale.getDefault())
    }
    private val fallbackPatterns = arrayOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
        "yyyy-MM-dd'T'HH:mm:ssXXX",
    )

    private fun twoDigits(s: String, idx: Int): Int {
        val d1 = s[idx] - '0'
        val d2 = s[idx + 1] - '0'
        if (d1 !in 0..9 || d2 !in 0..9) return -1
        return d1 * 10 + d2
    }

    private fun fastParseIsoUtcMs(s: String): Long? {
        if (s.length < 20 || s[4] != '-' || s[7] != '-' || (s[10] != 'T' && s[10] != ' ') || s[13] != ':' || s[16] != ':') {
            return null
        }
        val tzIdx = s.indexOf('Z', startIndex = 19)
        if (tzIdx != s.length - 1) return null
        var year = 0
        for (i in 0..3) {
            val d = s[i] - '0'
            if (d !in 0..9) return null
            year = year * 10 + d
        }
        val month = twoDigits(s, 5)
        val day = twoDigits(s, 8)
        val hour = twoDigits(s, 11)
        val min = twoDigits(s, 14)
        val sec = twoDigits(s, 17)
        if (month !in 1..12 || day !in 1..31 || hour !in 0..23 || min !in 0..59 || sec !in 0..59) return null

        var millis = 0
        if (s[19] == '.') {
            var factor = 100
            for (i in 20 until tzIdx) {
                val d = s[i] - '0'
                if (d !in 0..9) return null
                if (factor >= 1) {
                    millis += d * factor
                    factor /= 10
                }
            }
        } else if (tzIdx != 19) {
            return null
        }

        val y = if (month <= 2) year - 1 else year
        val era = (if (y >= 0) y else y - 399) / 400
        val yoe = y - era * 400
        val doy = (153 * (month + (if (month > 2) -3 else 9)) + 2) / 5 + day - 1
        val doe = yoe * 365 + yoe / 4 - yoe / 100 + doy
        val days = era * 146097L + doe - 719468L
        return days * 86_400_000L + hour * 3_600_000L + min * 60_000L + sec * 1_000L + millis
    }

    fun parseIsoMs(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        val trimmed = iso.trim()
        isoCache[trimmed]?.let { return it }

        val parsedMs = fastParseIsoUtcMs(trimmed) ?: run {
            var found: Long? = null
            for (pattern in fallbackPatterns) {
                try {
                    val fmt = SimpleDateFormat(pattern, Locale.US).apply {
                        timeZone = TimeZone.getTimeZone("UTC")
                    }
                    found = fmt.parse(trimmed)?.time
                    if (found != null) break
                } catch (_: Exception) {
                }
            }
            found
        }
        if (parsedMs != null) {
            if (isoCache.size > 512) isoCache.clear()
            isoCache[trimmed] = parsedMs
        }
        return parsedMs
    }

    fun formatClock(iso: String?): String {
        if (iso.isNullOrBlank()) return "--:--"
        val trimmed = iso.trim()
        clockCache[trimmed]?.let { return it }
        val ms = parseIsoMs(trimmed) ?: return "--:--"
        return try {
            val formatted = clockFmt.get()!!.format(Date(ms))
            if (clockCache.size > 512) clockCache.clear()
            clockCache[trimmed] = formatted
            formatted
        } catch (_: Exception) {
            "--:--"
        }
    }

    fun formatDurationMs(elapsedMs: Long?): String {
        if (elapsedMs == null) return "--:--"
        val totalSeconds = (elapsedMs.coerceAtLeast(0L)) / 1000L
        val hours = totalSeconds / 3600L
        val minutes = (totalSeconds % 3600L) / 60L
        val seconds = totalSeconds % 60L
        return if (hours > 0) {
            String.format(Locale.US, "%d:%02d:%02d", hours, minutes, seconds)
        } else {
            String.format(Locale.US, "%02d:%02d", minutes, seconds)
        }
    }

    fun elapsedBetween(startIso: String?, endIso: String?, effectiveServerNowMs: Long): Long? {
        val startMs = parseIsoMs(startIso) ?: return null
        val endMs = parseIsoMs(endIso) ?: effectiveServerNowMs
        return (endMs - startMs).coerceAtLeast(0L)
    }
}
