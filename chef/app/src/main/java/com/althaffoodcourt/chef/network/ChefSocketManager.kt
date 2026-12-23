package com.althaffoodcourt.chef.network

import com.althaffoodcourt.chef.data.ServerTimeUtils
import com.althaffoodcourt.chef.data.SocketConnState
import io.socket.client.IO
import io.socket.client.Socket
import okhttp3.OkHttpClient
import org.json.JSONObject
import java.net.URI

class ChefSocketManager(
    private val okHttpClient: OkHttpClient,
    private val onStateChanged: (SocketConnState, String?) -> Unit,
    private val onOrderUpdated: (KitchenOrderUiBundle, Long?) -> Unit,
    private val onOrderRemoved: (String) -> Unit,
) {
    @Volatile
    private var socket: Socket? = null
    @Volatile
    private var activeUrl: String = ""
    @Volatile
    private var activeToken: String = ""

    @Synchronized
    fun connect(baseUrl: String, token: String) {
        if (baseUrl == activeUrl && token == activeToken && socket?.connected() == true) {
            return
        }
        disconnect()
        activeUrl = baseUrl
        activeToken = token

        try {
            onStateChanged(SocketConnState.CONNECTING, null)
            val opts = IO.Options().apply {
                forceNew = true
                reconnection = true
                reconnectionAttempts = Int.MAX_VALUE
                reconnectionDelay = 1000
                reconnectionDelayMax = 5000
                timeout = 10000
                callFactory = okHttpClient
                webSocketFactory = okHttpClient
                transports = arrayOf("websocket", "polling")
                auth = mapOf("token" to token)
                extraHeaders = mapOf("Authorization" to listOf("Bearer $token"))
            }

            val s = IO.socket(URI.create(baseUrl), opts)
            s.on(Socket.EVENT_CONNECT) {
                onStateChanged(SocketConnState.CONNECTED, null)
            }
            s.on(Socket.EVENT_DISCONNECT) { args ->
                val reason = args.firstOrNull()?.toString()
                onStateChanged(SocketConnState.DISCONNECTED, reason)
            }
            s.on(Socket.EVENT_CONNECT_ERROR) { args ->
                val err = args.firstOrNull()?.toString() ?: "Socket connection failed"
                onStateChanged(SocketConnState.ERROR, err)
            }
            s.on("kitchen:order:updated") { args ->
                val payload = args.firstOrNull() as? JSONObject ?: return@on
                val orderObj = payload.optJSONObject("order") ?: return@on
                val serverNowMs = ServerTimeUtils.parseIsoMs(
                    payload.optString("serverNow", "").ifBlank { payload.optString("emittedAt", "") }
                )
                val parsed = ChefApiClient.parseKitchenOrder(orderObj)
                onOrderUpdated(parsed, serverNowMs)
            }
            s.on("kitchen:order:removed") { args ->
                val payload = args.firstOrNull() as? JSONObject ?: return@on
                val orderId = payload.optString("orderId", "")
                if (orderId.isNotBlank()) {
                    onOrderRemoved(orderId)
                }
            }
            s.connect()
            socket = s
        } catch (e: Exception) {
            onStateChanged(SocketConnState.ERROR, e.localizedMessage ?: "Socket error")
        }
    }

    fun disconnect() {
        try {
            socket?.off()
            socket?.disconnect()
            socket?.close()
        } catch (_: Exception) {
        }
        socket = null
        activeUrl = ""
        activeToken = ""
        onStateChanged(SocketConnState.DISCONNECTED, null)
    }
}
