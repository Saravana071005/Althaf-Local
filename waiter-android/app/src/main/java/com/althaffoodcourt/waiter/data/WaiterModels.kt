package com.althaffoodcourt.waiter.data

import androidx.compose.runtime.Immutable
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap

@Immutable
data class WaiterUser(
    val id: String,
    val adminId: String,
    val name: String,
    val role: String,
)

@Immutable
data class SeatInfo(
    val seatId: String,
    val seatNumber: Int,
    val label: String,
    val status: String,
    val billGroup: String?,
    val billGroupId: String?,
    val groupName: String,
    val paymentStatus: String,
)

@Immutable
data class BillGroupSummary(
    val id: String,
    val billGroupId: String,
    val groupCode: String,
    val groupName: String,
    val sessionId: String,
    val tableNumber: Int,
    val seatIds: List<String>,
    val seatLabels: List<String>,
    val status: String,
    val subtotal: Double,
    val discount: Double,
    val tax: Double,
    val totalAmount: Double,
    val paidAmount: Double,
    val pendingAmount: Double,
    val paymentStatus: String,
    val orders: List<WaiterOrder>,
)

@Immutable
data class TableSessionSummary(
    val id: String,
    val sessionCode: String,
    val sessionNumber: Int,
    val tableNumber: Int,
    val seatCount: Int = 4,
    val status: String,
    val openedAt: String?,
    val startedAt: String? = null,
    val totalAmount: Double,
    val paidAmount: Double,
    val pendingAmount: Double,
    val openedByWaiterId: String,
    val openedByWaiterName: String,
)

@Immutable
data class TableCardInfo(
    val tableNumber: Int,
    val tableName: String = "",
    val description: String = "",
    val isActive: Boolean = true,
    val capacity: Int,
    val seatCount: Int = 4,
    val currentStatus: String,
    val occupancyStatus: String,
    val engagementStatus: String,
    val assignedWaiterId: String?,
    val assignedWaiterName: String?,
    val isAssignedToMe: Boolean,
    val orderCount: Int,
    val sessionStartedAt: String? = null,
    val engagedAt: String?,
    val primaryOrderCode: String = "",
    val primaryGroupLabel: String = "",
    val releasedPendingCount: Int = 0,
    val seats: List<SeatInfo> = emptyList(),
    val billGroups: List<BillGroupSummary> = emptyList(),
    val currentSession: TableSessionSummary? = null,
    val activeOrders: List<WaiterOrder>,
)

@Immutable
data class MenuCategory(
    val id: String,
    val name: String,
    val slug: String,
)

@Immutable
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

@Immutable
data class CartEntry(
    val product: MenuProduct,
    val quantity: Int,
)

@Immutable
data class WaiterOrderItem(
    val itemId: String,
    val itemIndex: Int,
    val productName: String,
    val quantity: Int,
    val unitPrice: Double = 0.0,
    val lineTotal: Double = 0.0,
    val itemStatus: String,
    val servedQuantity: Int,
    val seatId: String = "",
    val billGroupId: String = "",
    val confirmedAt: String?,
    val preparingAt: String?,
    val kitchenReadyAt: String?,
    val servedAt: String?,
)

@Immutable
data class WaiterOrder(
    val id: String,
    val orderCode: String,
    val tableNumber: Int?,
    val tableSession: String? = null,
    val tableSessionCode: String = "",
    val billGroup: String? = null,
    val billGroupId: String = "",
    val billGroupName: String = "",
    val seatIds: List<String> = emptyList(),
    val orderStatus: String,
    val totalAmount: Double = 0.0,
    val assignedWaiterId: String,
    val assignedWaiterName: String,
    val customerName: String?,
    val customerNote: String,
    val cancelledReason: String = "",
    val cancelledBy: String = "",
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

@Immutable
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
        // Fast path for standard Mongo/Node ISO strings: YYYY-MM-DDTHH:mm:ss(.SSS)?Z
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

        // Howard Hinnant civil-from-days / days-from-civil exact Gregorian epoch calculation (allocation-free)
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
