package com.althaffoodcourt.waiter.network

import android.util.Log
import com.althaffoodcourt.waiter.data.MenuCategory
import com.althaffoodcourt.waiter.data.MenuProduct
import com.althaffoodcourt.waiter.data.ServerHealthInfo
import com.althaffoodcourt.waiter.data.ServerTimeUtils
import com.althaffoodcourt.waiter.data.TableCardInfo
import com.althaffoodcourt.waiter.data.WaiterAlertItem
import com.althaffoodcourt.waiter.data.WaiterOrder
import com.althaffoodcourt.waiter.data.WaiterOrderItem
import com.althaffoodcourt.waiter.data.WaiterUser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.ConnectionPool
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

data class WaiterDashboardPayload(
    val tables: List<TableCardInfo>,
    val myOrders: List<WaiterOrder>,
    val completedOrdersCount: Int,
    val servingDelayThresholdMinutes: Int,
    val notifications: List<WaiterAlertItem>,
    val serverNowMs: Long?,
)

data class WaiterTableMenuPayload(
    val categories: List<MenuCategory>,
    val products: List<MenuProduct>,
    val activeOrders: List<WaiterOrder>,
    val recentOrders: List<WaiterOrder>,
    val serverNowMs: Long?,
)

data class LoginResult(
    val token: String,
    val user: WaiterUser,
)

class ApiException(val code: Int, message: String) : Exception(message)

class WaiterApiClient {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectionPool(ConnectionPool(8, 5, TimeUnit.MINUTES))
        .retryOnConnectionFailure(true)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    suspend fun checkHealth(baseUrl: String): ServerHealthInfo = withContext(Dispatchers.IO) {
        val startedAt = System.currentTimeMillis()
        val req = Request.Builder().url("$baseUrl/api/health").get().build()
        try {
            client.newCall(req).execute().use { resp ->
                val latency = System.currentTimeMillis() - startedAt
                val body = resp.body?.string().orEmpty()
                val root = try {
                    JSONObject(body.ifBlank { "{}" })
                } catch (_: Exception) {
                    JSONObject()
                }
                val data = root.optJSONObject("data")
                val dbConnected = data?.optBoolean("dbConnected", false) ?: false
                val status = data?.optString("status", if (resp.isSuccessful) "healthy" else "error")
                    ?: if (resp.isSuccessful) "healthy" else "http-${resp.code}"
                val serverNow = data?.optString("serverNow", "")?.takeIf { it.isNotBlank() }
                    ?: data?.optString("timestamp", "")
                val msg = root.optString("message", "").ifBlank {
                    when {
                        resp.isSuccessful && dbConnected -> "Server & Atlas connected"
                        resp.isSuccessful -> "Server responded (non-JSON/no DB status)"
                        else -> "Server returned HTTP ${resp.code} at $baseUrl"
                    }
                }
                ServerHealthInfo(
                    ok = resp.isSuccessful && dbConnected,
                    dbConnected = dbConnected,
                    status = status,
                    message = msg,
                    serverNowMs = ServerTimeUtils.parseIsoMs(serverNow),
                    latencyMs = latency,
                )
            }
        } catch (e: IOException) {
            ServerHealthInfo(
                ok = false,
                dbConnected = false,
                status = "unreachable",
                message = "Cannot reach $baseUrl (${e.localizedMessage ?: "network error"})",
                serverNowMs = null,
                latencyMs = System.currentTimeMillis() - startedAt,
            )
        } catch (e: Exception) {
            ServerHealthInfo(
                ok = false,
                dbConnected = false,
                status = "error",
                message = "Unexpected response from $baseUrl (${e.localizedMessage ?: "parse error"})",
                serverNowMs = null,
                latencyMs = System.currentTimeMillis() - startedAt,
            )
        }
    }

    suspend fun login(baseUrl: String, waiterId: String, password: String): LoginResult =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply {
                put("adminId", waiterId.trim())
                put("password", password)
                put("expectedRole", "WAITER")
            }
            val req = Request.Builder()
                .url("$baseUrl/api/auth/login")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            val root = executeJson(req, baseUrl)
            val data = root.optJSONObject("data") ?: throw ApiException(500, "Invalid login payload.")
            val token = data.optString("token", "")
            val userObj = data.optJSONObject("user")
            if (token.isBlank() || userObj == null) {
                throw ApiException(500, "Missing token in login response.")
            }
            val role = userObj.optString("role", "")
            if (role != "WAITER" && role != "ADMIN") {
                throw ApiException(403, "Account is not authorized for Waiter App.")
            }
            LoginResult(token = token, user = parseUser(userObj))
        }

    suspend fun fetchMe(baseUrl: String, token: String): WaiterUser = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$baseUrl/api/auth/me")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        val root = executeJson(req, baseUrl)
        val userObj = root.optJSONObject("data")?.optJSONObject("user")
            ?: throw ApiException(401, "Session verification failed.")
        val role = userObj.optString("role", "")
        if (role != "WAITER" && role != "ADMIN") {
            throw ApiException(403, "Role $role is not authorized in Waiter App.")
        }
        parseUser(userObj)
    }

    suspend fun fetchDashboard(baseUrl: String, token: String): WaiterDashboardPayload =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("$baseUrl/api/waiter/tables")
                .header("Authorization", "Bearer $token")
                .get()
                .build()
            val root = executeJson(req, baseUrl)
            val data = root.optJSONObject("data") ?: JSONObject()

            val tablesArr = data.optJSONArray("tables") ?: JSONArray()
            val tables = ArrayList<TableCardInfo>(tablesArr.length())
            for (i in 0 until tablesArr.length()) {
                val t = tablesArr.optJSONObject(i) ?: continue
                val waiterObj = t.optJSONObject("assignedWaiter")
                val ordArr = t.optJSONArray("activeOrders") ?: JSONArray()
                val activeOrders = ArrayList<WaiterOrder>(ordArr.length())
                for (j in 0 until ordArr.length()) {
                    ordArr.optJSONObject(j)?.let { activeOrders.add(parseOrder(it)) }
                }
                tables.add(
                    TableCardInfo(
                        tableNumber = t.optInt("tableNumber", i + 1),
                        capacity = t.optInt("capacity", 4),
                        occupancyStatus = t.optString("occupancyStatus", "AVAILABLE"),
                        engagementStatus = t.optString("engagementStatus", "FREE"),
                        assignedWaiterId = waiterObj?.optString("waiterId", "")?.takeIf { it.isNotBlank() },
                        assignedWaiterName = waiterObj?.optString("name", "")?.takeIf { it.isNotBlank() },
                        isAssignedToMe = t.optBoolean("isAssignedToMe", false),
                        orderCount = t.optInt("orderCount", activeOrders.size),
                        engagedAt = optNullableString(t, "engagedAt"),
                        activeOrders = activeOrders,
                    )
                )
            }

            val myOrdersArr = data.optJSONArray("myOrders") ?: JSONArray()
            val myOrders = ArrayList<WaiterOrder>(myOrdersArr.length())
            for (i in 0 until myOrdersArr.length()) {
                myOrdersArr.optJSONObject(i)?.let { myOrders.add(parseOrder(it)) }
            }

            val notifArr = data.optJSONArray("notifications") ?: JSONArray()
            val alerts = ArrayList<WaiterAlertItem>(notifArr.length())
            for (i in 0 until notifArr.length()) {
                val n = notifArr.optJSONObject(i) ?: continue
                alerts.add(
                    WaiterAlertItem(
                        id = n.optString("_id", ""),
                        title = n.optString("title", "Service Alert"),
                        message = n.optString("message", ""),
                        type = n.optString("type", "DELAY"),
                        tableNumber = if (n.isNull("tableNumber")) null else n.optInt("tableNumber"),
                        orderCode = optNullableString(n, "orderCode"),
                        createdAt = optNullableString(n, "createdAt"),
                        isLocal = false,
                    )
                )
            }

            val serverNowMs = ServerTimeUtils.parseIsoMs(
                data.optString("serverNow", "").ifBlank { data.optString("generatedAt", "") }
            )

            WaiterDashboardPayload(
                tables = tables,
                myOrders = myOrders,
                completedOrdersCount = data.optInt("completedOrdersCount", 0),
                servingDelayThresholdMinutes = data.optInt("servingDelayThresholdMinutes", 8),
                notifications = alerts,
                serverNowMs = serverNowMs,
            )
        }

    suspend fun scanQrCode(baseUrl: String, token: String, qrValue: String): Int =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply {
                put("qrValue", qrValue.trim())
            }
            val req = Request.Builder()
                .url("$baseUrl/api/waiter/qr/scan")
                .header("Authorization", "Bearer $token")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            val root = executeJson(req, baseUrl)
            val tbl = root.optJSONObject("data")?.optInt("tableNumber", -1) ?: -1
            if (tbl < 1) throw ApiException(400, "Could not resolve table number from QR code.")
            tbl
        }

    suspend fun selectTableWithMenu(
        baseUrl: String,
        token: String,
        tableNumber: Int,
    ): WaiterTableMenuPayload = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$baseUrl/api/waiter/tables/$tableNumber/select?includeMenu=1")
            .header("Authorization", "Bearer $token")
            .post("{}".toRequestBody(jsonMediaType))
            .build()
        val root = executeJson(req, baseUrl)
        parseTableMenuData(root.optJSONObject("data") ?: JSONObject())
    }

    suspend fun fetchTableMenuAndOrders(
        baseUrl: String,
        token: String,
        tableNumber: Int,
    ): WaiterTableMenuPayload = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$baseUrl/api/waiter/tables/$tableNumber?directSelect=1")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        val root = executeJson(req, baseUrl)
        parseTableMenuData(root.optJSONObject("data") ?: JSONObject())
    }

    private fun parseTableMenuData(data: JSONObject): WaiterTableMenuPayload {

        val catArr = data.optJSONArray("categories") ?: JSONArray()
        val categories = ArrayList<MenuCategory>(catArr.length())
        for (i in 0 until catArr.length()) {
            val c = catArr.optJSONObject(i) ?: continue
            categories.add(
                MenuCategory(
                    id = c.optString("_id", ""),
                    name = c.optString("name", "Category"),
                    slug = c.optString("slug", ""),
                )
            )
        }

        val prodArr = data.optJSONArray("products") ?: JSONArray()
        val products = ArrayList<MenuProduct>(prodArr.length())
        for (i in 0 until prodArr.length()) {
            val p = prodArr.optJSONObject(i) ?: continue
            val catObj = p.optJSONObject("categoryId")
            val catName = catObj?.optString("name", "") ?: p.optString("categoryName", "")
            val catId = catObj?.optString("_id", "")?.takeIf { it.isNotBlank() }
                ?: optNullableString(p, "categoryId")
            products.add(
                MenuProduct(
                    id = p.optString("_id", ""),
                    productId = p.optString("productId", ""),
                    name = p.optString("productName", "Dish"),
                    categoryId = catId,
                    categoryName = catName.ifBlank { "General" },
                    effectivePrice = p.optDouble("effectivePrice", p.optDouble("price", 0.0)),
                    originalPrice = p.optDouble("price", 0.0),
                    hasOffer = p.optBoolean("hasActiveOffer", false),
                    availabilityStatus = p.optString("availabilityStatus", "")
                        .ifBlank { p.optString("availability", "AVAILABLE") },
                )
            )
        }

        val activeArr = data.optJSONArray("activeOrders") ?: JSONArray()
        val active = ArrayList<WaiterOrder>(activeArr.length())
        for (i in 0 until activeArr.length()) {
            activeArr.optJSONObject(i)?.let { active.add(parseOrder(it)) }
        }

        val recentArr = data.optJSONArray("recentOrders") ?: JSONArray()
        val recent = ArrayList<WaiterOrder>(recentArr.length())
        for (i in 0 until recentArr.length()) {
            recentArr.optJSONObject(i)?.let { recent.add(parseOrder(it)) }
        }

        return WaiterTableMenuPayload(
            categories = categories,
            products = products,
            activeOrders = active,
            recentOrders = recent,
            serverNowMs = ServerTimeUtils.parseIsoMs(data.optString("serverNow", "")),
        )
    }

    suspend fun submitOrder(
        baseUrl: String,
        token: String,
        tableNumber: Int,
        items: List<Pair<String, Int>>,
        customerName: String,
        customerMobile: String,
        customerNote: String,
        clientRequestId: String,
    ): WaiterOrder = withContext(Dispatchers.IO) {
        val itemsJson = JSONArray()
        items.forEach { (prodId, qty) ->
            itemsJson.put(
                JSONObject().apply {
                    put("product", prodId)
                    put("quantity", qty)
                }
            )
        }
        val payload = JSONObject().apply {
            put("items", itemsJson)
            if (customerName.isNotBlank()) put("customerName", customerName.trim())
            if (customerMobile.isNotBlank()) put("customerMobile", customerMobile.trim())
            if (customerNote.isNotBlank()) put("customerNote", customerNote.trim())
            put("clientRequestId", clientRequestId)
            put("directSelect", true)
        }
        val req = Request.Builder()
            .url("$baseUrl/api/waiter/tables/$tableNumber/orders")
            .header("Authorization", "Bearer $token")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()
        val root = executeJson(req, baseUrl)
        val data = root.optJSONObject("data") ?: throw ApiException(500, "Missing order in response.")
        parseOrder(data)
    }

    suspend fun markItemServed(
        baseUrl: String,
        token: String,
        orderId: String,
        itemId: String,
    ): WaiterOrder = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$baseUrl/api/waiter/orders/$orderId/items/$itemId/serve")
            .header("Authorization", "Bearer $token")
            .patch("{}".toRequestBody(jsonMediaType))
            .build()
        val root = executeJson(req, baseUrl)
        val orderObj = root.optJSONObject("data")?.optJSONObject("order")
            ?: throw ApiException(500, "Missing updated order.")
        parseOrder(orderObj)
    }

    suspend fun cancelOrder(baseUrl: String, token: String, orderId: String, reason: String): WaiterOrder =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply {
                put("reason", reason.ifBlank { "Cancelled by waiter" })
            }
            val req = Request.Builder()
                .url("$baseUrl/api/waiter/orders/$orderId/cancel")
                .header("Authorization", "Bearer $token")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            val root = executeJson(req, baseUrl)
            val data = root.optJSONObject("data") ?: throw ApiException(500, "Missing order response.")
            parseOrder(data)
        }

    suspend fun acknowledgeNotification(baseUrl: String, token: String, notificationId: String) =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("$baseUrl/api/notifications/$notificationId/acknowledge")
                .header("Authorization", "Bearer $token")
                .patch("{}".toRequestBody(jsonMediaType))
                .build()
            executeJson(req, baseUrl)
        }

    private fun executeJson(req: Request, baseUrl: String): JSONObject {
        val startedAt = System.nanoTime()
        try {
            client.newCall(req).execute().use { resp ->
                val elapsedMs = (System.nanoTime() - startedAt) / 1_000_000.0
                val rawBody = resp.body?.string().orEmpty()
                val serverTiming = resp.header("Server-Timing") ?: "-"
                Log.d("WaiterPerf", "${req.method} ${req.url.encodedPath} -> ${resp.code} in ${"%.1f".format(elapsedMs)}ms | server=$serverTiming")
                val json = try {
                    JSONObject(rawBody.ifBlank { "{}" })
                } catch (_: Exception) {
                    JSONObject()
                }
                if (!resp.isSuccessful || !json.optBoolean("success", true)) {
                    val serverMsg = json.optString("message", "").ifBlank {
                        json.optString("error", "").ifBlank { "Request failed (HTTP ${resp.code})." }
                    }
                    throw ApiException(resp.code, serverMsg)
                }
                return json
            }
        } catch (e: ApiException) {
            throw e
        } catch (e: IOException) {
            throw ApiException(
                0,
                "Cannot reach centralized server at $baseUrl (${e.localizedMessage ?: "network error"})."
            )
        }
    }

    private fun parseUser(obj: JSONObject): WaiterUser {
        val id = obj.optString("id", "").ifBlank { obj.optString("_id", "") }
        return WaiterUser(
            id = id,
            adminId = obj.optString("adminId", ""),
            name = obj.optString("name", obj.optString("adminId", "Waiter")),
            role = obj.optString("role", "WAITER"),
        )
    }

    companion object {
        fun parseOrder(obj: JSONObject): WaiterOrder {
            val rawItems = obj.optJSONArray("items") ?: JSONArray()
            val items = ArrayList<WaiterOrderItem>(rawItems.length())
            for (idx in 0 until rawItems.length()) {
                val it = rawItems.optJSONObject(idx) ?: continue
                val resolvedItemId = optNullableString(it, "itemId")
                    ?: optNullableString(it, "_id")
                    ?: "idx-${it.optInt("itemIndex", idx)}"
                items.add(
                    WaiterOrderItem(
                        itemId = resolvedItemId,
                        itemIndex = it.optInt("itemIndex", idx),
                        productName = it.optString("productName", "Menu Item"),
                        quantity = it.optInt("quantity", 1).coerceAtLeast(1),
                        itemStatus = it.optString("itemStatus", "PENDING"),
                        servedQuantity = it.optInt("servedQuantity", 0),
                        confirmedAt = optNullableString(it, "confirmedAt"),
                        preparingAt = optNullableString(it, "preparingAt"),
                        kitchenReadyAt = optNullableString(it, "kitchenReadyAt"),
                        servedAt = optNullableString(it, "servedAt"),
                    )
                )
            }
            return WaiterOrder(
                id = obj.optString("_id", ""),
                orderCode = obj.optString("orderCode", "#---"),
                tableNumber = if (obj.isNull("tableNumber")) null else obj.optInt("tableNumber"),
                orderStatus = obj.optString("orderStatus", "NEW"),
                assignedWaiterId = obj.optString("assignedWaiterId", ""),
                assignedWaiterName = obj.optString("assignedWaiterName", ""),
                customerName = optNullableString(obj, "customerName"),
                customerNote = obj.optString("customerNote", ""),
                submittedAt = optNullableString(obj, "submittedAt"),
                adminReceivedAt = optNullableString(obj, "adminReceivedAt"),
                acceptedAt = optNullableString(obj, "acceptedAt"),
                kitchenSentAt = optNullableString(obj, "kitchenSentAt"),
                chefReceivedAt = optNullableString(obj, "chefReceivedAt"),
                preparingAt = optNullableString(obj, "preparingAt"),
                readyAt = optNullableString(obj, "readyAt"),
                servedAt = optNullableString(obj, "servedAt"),
                rejectedAt = optNullableString(obj, "rejectedAt"),
                rejectedReason = obj.optString("rejectedReason", ""),
                createdAt = optNullableString(obj, "createdAt"),
                items = items,
            )
        }

        private fun optNullableString(obj: JSONObject, key: String): String? {
            if (obj.isNull(key)) return null
            val v = obj.optString(key, "")
            return v.takeIf { it.isNotBlank() && it != "null" }
        }
    }
}
