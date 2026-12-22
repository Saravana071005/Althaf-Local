package com.althaffoodcourt.chef.data

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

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
    private val patterns = arrayOf(
        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
        "yyyy-MM-dd'T'HH:mm:ss'Z'",
        "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
        "yyyy-MM-dd'T'HH:mm:ssXXX",
    )

    fun parseIsoMs(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        val trimmed = iso.trim()
        for (pattern in patterns) {
            try {
                val fmt = SimpleDateFormat(pattern, Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                val parsed = fmt.parse(trimmed)
                if (parsed != null) return parsed.time
            } catch (_: Exception) {
            }
        }
        return null
    }

    fun formatClock(iso: String?): String {
        val ms = parseIsoMs(iso) ?: return "--:--"
        return try {
            val fmt = SimpleDateFormat("hh:mm:ss a", Locale.getDefault())
            fmt.format(Date(ms))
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
