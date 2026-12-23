package com.althaffoodcourt.waiter.network

import com.althaffoodcourt.waiter.data.SocketConnState
import io.socket.client.IO
import io.socket.client.Socket
import okhttp3.OkHttpClient
import org.json.JSONObject
import java.net.URI

class WaiterSocketManager(
    private val okHttpClient: OkHttpClient,
    private val onStateChanged: (SocketConnState, String?) -> Unit,
    private val onRealtimeSignal: (eventName: String, payload: JSONObject?) -> Unit,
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
                onStateChanged(SocketConnState.DISCONNECTED, args.firstOrNull()?.toString())
            }
            s.on(Socket.EVENT_CONNECT_ERROR) { args ->
                onStateChanged(SocketConnState.ERROR, args.firstOrNull()?.toString() ?: "Socket error")
            }

            val watchedEvents = listOf(
                "waiter:order:submitted",
                "waiter:order:confirmed",
                "waiter:order:rejected",
                "waiter:order:updated",
                "waiter:item:ready",
                "waiter:order:served",
                "waiter:order:cancelled",
                "table:monitoring:updated",
                "table:session:updated",
                "table:billgroup:updated",
                "table:released_pending_payment",
                "table:updated",
                "waiter:table:closed",
                "waiter:billgroup:paid",
                "notification:created",
                "notification:updated",
            )
            watchedEvents.forEach { evt ->
                s.on(evt) { args ->
                    val payload = args.firstOrNull() as? JSONObject
                    onRealtimeSignal(evt, payload)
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
