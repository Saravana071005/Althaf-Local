package com.althaffoodcourt.chef.network

import android.util.Log
import androidx.compose.runtime.Immutable
import com.althaffoodcourt.chef.BuildConfig
import com.althaffoodcourt.chef.data.ChefUser
import com.althaffoodcourt.chef.data.KitchenItem
import com.althaffoodcourt.chef.data.KitchenOrder
import com.althaffoodcourt.chef.data.ServerHealthInfo
import com.althaffoodcourt.chef.data.ServerTimeUtils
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
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

@Immutable
data class KitchenOrderUiBundle(
    val order: KitchenOrder,
    val items: List<KitchenItem>,
)

data class KitchenQueueResult(
    val orders: List<KitchenOrderUiBundle>,
    val serverNowMs: Long?,
)

data class LoginResult(
    val token: String,
    val user: ChefUser,
)

class ApiException(val code: Int, message: String) : Exception(message)

class ChefApiClient {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectionPool(ConnectionPool(6, 5, TimeUnit.MINUTES))
        .retryOnConnectionFailure(true)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .build()

    /** Shares the warm TCP/TLS ConnectionPool & Dispatcher without imposing HTTP callTimeout on long-lived WebSockets. */
    val socketOkHttpClient: OkHttpClient by lazy {
        client.newBuilder()
            .callTimeout(0, TimeUnit.MILLISECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .pingInterval(15, TimeUnit.SECONDS)
            .build()
    }

    suspend fun checkHealth(baseUrl: String): ServerHealthInfo = withContext(Dispatchers.IO) {
        val startedAt = System.currentTimeMillis()
        val req = Request.Builder()
            .url("$baseUrl/api/health")
            .get()
            .build()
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

    suspend fun login(baseUrl: String, chefId: String, password: String): LoginResult =
        withContext(Dispatchers.IO) {
            val payload = JSONObject().apply {
                put("adminId", chefId.trim())
                put("password", password)
                put("expectedRole", "CHEF")
            }
            val req = Request.Builder()
                .url("$baseUrl/api/auth/login")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()

            val root = executeJson(req, baseUrl)
            val data = root.optJSONObject("data")
                ?: throw ApiException(500, "Unexpected login response from server.")
            val token = data.optString("token", "")
            val userObj = data.optJSONObject("user")
            if (token.isBlank() || userObj == null) {
                throw ApiException(500, "Missing authentication token.")
            }
            val role = userObj.optString("role", "")
            if (role != "CHEF" && role != "ADMIN") {
                throw ApiException(403, "Account is not authorized for the Chef Kitchen Portal.")
            }
            LoginResult(
                token = token,
                user = parseChefUser(userObj),
            )
        }

    suspend fun fetchMe(baseUrl: String, token: String): ChefUser = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("$baseUrl/api/auth/me")
            .header("Authorization", "Bearer $token")
            .get()
            .build()
        val root = executeJson(req, baseUrl)
        val userObj = root.optJSONObject("data")?.optJSONObject("user")
            ?: throw ApiException(401, "Invalid session response.")
        val role = userObj.optString("role", "")
        if (role != "CHEF" && role != "ADMIN") {
            throw ApiException(403, "Role $role is not authorized in Chef App.")
        }
        parseChefUser(userObj)
    }

    suspend fun fetchKitchenOrders(baseUrl: String, token: String): KitchenQueueResult =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url("$baseUrl/api/orders/kitchen")
                .header("Authorization", "Bearer $token")
                .get()
                .build()
            val root = executeJson(req, baseUrl)
            val dataArr = root.optJSONArray("data") ?: JSONArray()
            val list = ArrayList<KitchenOrderUiBundle>(dataArr.length())
            var latestServerNow: Long? = null

            for (i in 0 until dataArr.length()) {
                val obj = dataArr.optJSONObject(i) ?: continue
                val bundle = parseKitchenOrder(obj)
                list.add(bundle)
                val nowIso = obj.optString("serverNow", "")
                ServerTimeUtils.parseIsoMs(nowIso)?.let { latestServerNow = it }
            }
            KitchenQueueResult(orders = list, serverNowMs = latestServerNow)
        }

    suspend fun ackKitchenReceived(baseUrl: String, token: String, orderIds: List<String>) =
        withContext(Dispatchers.IO) {
            if (orderIds.isEmpty()) return@withContext
            val payload = JSONObject().apply {
                put("orderIds", JSONArray(orderIds))
            }
            val req = Request.Builder()
                .url("$baseUrl/api/orders/kitchen/received")
                .header("Authorization", "Bearer $token")
                .post(payload.toString().toRequestBody(jsonMediaType))
                .build()
            executeJson(req, baseUrl)
        }

    suspend fun updateItemKitchenStatus(
        baseUrl: String,
        token: String,
        orderId: String,
        itemId: String,
        targetStatus: String,
    ): Pair<KitchenOrderUiBundle, Long?> = withContext(Dispatchers.IO) {
        val cleanOrderId = orderId.trim()
        val cleanItemId = itemId.trim().takeIf { it.isNotBlank() && it != "null" }
            ?: throw ApiException(400, "Missing kitchen item identifier.")
        val encodedOrderId = URLEncoder.encode(cleanOrderId, "UTF-8")
        val encodedItemId = URLEncoder.encode(cleanItemId, "UTF-8")
        val payload = JSONObject().apply {
            put("status", targetStatus)
            put("itemId", cleanItemId)
        }
        val req = Request.Builder()
            .url("$baseUrl/api/orders/$encodedOrderId/items/$encodedItemId/kitchen-status")
            .header("Authorization", "Bearer $token")
            .patch(payload.toString().toRequestBody(jsonMediaType))
            .build()
        val root = executeJson(req, baseUrl)
        val data = root.optJSONObject("data")
            ?: throw ApiException(500, "Missing order update in response.")
        val orderObj = data.optJSONObject("order")
            ?: throw ApiException(500, "Missing updated kitchen order.")
        val serverNowMs = ServerTimeUtils.parseIsoMs(data.optString("serverNow", ""))
        parseKitchenOrder(orderObj) to serverNowMs
    }

    private fun executeJson(req: Request, baseUrl: String): JSONObject {
        val startedAt = System.nanoTime()
        try {
            client.newCall(req).execute().use { resp ->
                val rawBody = resp.body?.string().orEmpty()
                if (BuildConfig.DEBUG) {
                    val elapsedMs = (System.nanoTime() - startedAt) / 1_000_000.0
                    val serverTiming = resp.header("Server-Timing") ?: "-"
                    Log.d("ChefPerf", "${req.method} ${req.url.encodedPath} -> ${resp.code} in ${"%.1f".format(elapsedMs)}ms | server=$serverTiming")
                }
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
                "Cannot reach centralized server at $baseUrl. Check internet/Wi-Fi and Server URL (${e.localizedMessage ?: "network error"})."
            )
        }
    }

    private fun parseChefUser(obj: JSONObject): ChefUser {
        val id = obj.optString("id", "").ifBlank { obj.optString("_id", "") }
        return ChefUser(
            id = id,
            adminId = obj.optString("adminId", ""),
            name = obj.optString("name", obj.optString("adminId", "Chef")),
            role = obj.optString("role", "CHEF"),
        )
    }

    companion object {
        fun parseKitchenOrder(obj: JSONObject): KitchenOrderUiBundle {
            val order = KitchenOrder(
                id = obj.optString("_id", ""),
                orderCode = obj.optString("orderCode", "#---"),
                orderType = obj.optString("orderType", "DINING"),
                orderStatus = obj.optString("orderStatus", "ACCEPTED"),
                assignedWaiterId = obj.optString("assignedWaiterId", ""),
                assignedWaiterName = obj.optString("assignedWaiterName", ""),
                submittedByRole = obj.optString("submittedByRole", "WAITER"),
                submittedAt = optNullableString(obj, "submittedAt"),
                adminReceivedAt = optNullableString(obj, "adminReceivedAt"),
                acceptedAt = optNullableString(obj, "acceptedAt"),
                kitchenSentAt = optNullableString(obj, "kitchenSentAt"),
                chefReceivedAt = optNullableString(obj, "chefReceivedAt"),
                preparingAt = optNullableString(obj, "preparingAt"),
                readyAt = optNullableString(obj, "readyAt"),
                createdAt = optNullableString(obj, "createdAt"),
            )

            val rawItems = obj.optJSONArray("items") ?: JSONArray()
            val items = ArrayList<KitchenItem>(rawItems.length())
            for (idx in 0 until rawItems.length()) {
                val it = rawItems.optJSONObject(idx) ?: continue
                val resolvedItemId = optNullableString(it, "itemId")
                    ?: optNullableString(it, "_id")
                    ?: "idx-${it.optInt("itemIndex", idx)}"
                items.add(
                    KitchenItem(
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
            return KitchenOrderUiBundle(order = order, items = items)
        }

        private fun optNullableString(obj: JSONObject, key: String): String? {
            if (obj.isNull(key)) return null
            val v = obj.optString(key, "")
            return v.takeIf { it.isNotBlank() && it != "null" }
        }
    }
}
