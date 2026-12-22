package com.althaffoodcourt.waiter.data

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class WaiterUser(
    val id: String,
    val adminId: String,
    val name: String,
    val role: String,
)

data class TableCardInfo(
    val tableNumber: Int,
    val capacity: Int,
    val occupancyStatus: String,
    val engagementStatus: String,
    val assignedWaiterId: String?,
    val assignedWaiterName: String?,
    val isAssignedToMe: Boolean,
    val orderCount: Int,
    val engagedAt: String?,
    val activeOrders: List<WaiterOrder>,
)

data class MenuCategory(
    val id: String,
    val name: String,
    val slug: String,
)

data class MenuProduct(
    val id: String,
    val productId: String,
    val name: String,
    val categoryId: String?,
    val categoryName: String,
    val effectivePrice: Double,
    val originalPrice: Double,
    val hasOffer: Boolean,
    val availabilityStatus: String,
)

data class CartEntry(
    val product: MenuProduct,
    val quantity: Int,
)

data class WaiterOrderItem(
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

data class WaiterOrder(
    val id: String,
    val orderCode: String,
    val tableNumber: Int?,
    val orderStatus: String,
    val assignedWaiterId: String,
    val assignedWaiterName: String,
    val customerName: String?,
    val customerNote: String,
    val submittedAt: String?,
    val adminReceivedAt: String?,
    val acceptedAt: String?,
    val kitchenSentAt: String?,
    val chefReceivedAt: String?,
    val preparingAt: String?,
    val readyAt: String?,
    val servedAt: String?,
    val rejectedAt: String?,
    val rejectedReason: String,
    val createdAt: String?,
    val items: List<WaiterOrderItem>,
)

data class WaiterAlertItem(
    val id: String,
    val title: String,
    val message: String,
    val type: String,
    val tableNumber: Int?,
    val orderCode: String?,
    val createdAt: String?,
    val isLocal: Boolean = false,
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
            SimpleDateFormat("hh:mm:ss a", Locale.getDefault()).format(Date(ms))
        } catch (_: Exception) {
            "--:--"
        }
    }

    fun formatDurationMs(elapsedMs: Long?): String {
        if (elapsedMs == null) return "--:--"
        val totalSeconds = elapsedMs.coerceAtLeast(0L) / 1000L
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
