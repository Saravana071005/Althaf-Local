package com.althaffoodcourt.chef.ui

import android.app.Application
import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.althaffoodcourt.chef.data.ChefPrefs
import com.althaffoodcourt.chef.data.ChefUser
import com.althaffoodcourt.chef.data.ServerHealthInfo
import com.althaffoodcourt.chef.data.SocketConnState
import com.althaffoodcourt.chef.network.ApiException
import com.althaffoodcourt.chef.network.ChefApiClient
import com.althaffoodcourt.chef.network.ChefSocketManager
import com.althaffoodcourt.chef.network.KitchenOrderUiBundle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class KitchenFilterTab(val label: String) {
    ALL("All Active"),
    NEW("New"),
    PREPARING("Preparing"),
    READY("All Ready"),
}

data class ChefUiState(
    val serverUrl: String = "",
    val healthInfo: ServerHealthInfo? = null,
    val checkingHealth: Boolean = false,
    val showServerDialog: Boolean = false,
    val restoringSession: Boolean = true,
    val user: ChefUser? = null,
    val loggingIn: Boolean = false,
    val loginError: String? = null,
    val orders: List<KitchenOrderUiBundle> = emptyList(),
    val loadingOrders: Boolean = false,
    val queueError: String? = null,
    val socketState: SocketConnState = SocketConnState.DISCONNECTED,
    val socketError: String? = null,
    val selectedTab: KitchenFilterTab = KitchenFilterTab.ALL,
    val searchQuery: String = "",
    val inFlightItemKeys: Set<String> = emptySet(),
    val actionBanner: String? = null,
    val soundEnabled: Boolean = true,
    val serverClockOffsetMs: Long = 0L,
    val localTickMs: Long = System.currentTimeMillis(),
)

class ChefViewModel(application: Application) : AndroidViewModel(application) {
    private val prefs = ChefPrefs(application)
    private val api = ChefApiClient()
    private val knownOrderIds = HashSet<String>()
    private var initialFetchDone = false

    private val _uiState = MutableStateFlow(
        ChefUiState(
            serverUrl = prefs.getServerUrl(),
            soundEnabled = prefs.isSoundEnabled(),
            user = prefs.getUser(),
        )
    )
    val uiState: StateFlow<ChefUiState> = _uiState.asStateFlow()

    private val socketManager = ChefSocketManager(
        onStateChanged = { state, err ->
            _uiState.update { it.copy(socketState = state, socketError = err) }
            if (state == SocketConnState.CONNECTED) {
                refreshKitchenOrders(silent = true)
            }
        },
        onOrderUpdated = { bundle, serverNowMs ->
            handleRealtimeOrderUpdated(bundle, serverNowMs)
        },
        onOrderRemoved = { orderId ->
            _uiState.update { st ->
                knownOrderIds.remove(orderId)
                st.copy(orders = st.orders.filterNot { it.order.id == orderId })
            }
        },
    )

    init {
        startTimersAndPolling()
        bootstrapSession()
    }

    private fun startTimersAndPolling() {
        // 1-second UI tick for persistent server-synchronized elapsed timers
        viewModelScope.launch {
            while (true) {
                delay(1000L)
                _uiState.update { it.copy(localTickMs = System.currentTimeMillis()) }
            }
        }
        // Fallback polling: 4s when Socket.IO disconnected, 15s drift safety reconcile when connected
        viewModelScope.launch {
            var counter = 0
            while (true) {
                delay(4000L)
                counter += 1
                val st = _uiState.value
                if (st.user != null && prefs.getToken() != null) {
                    val shouldPoll = st.socketState != SocketConnState.CONNECTED || (counter % 4 == 0)
                    if (shouldPoll) {
                        refreshKitchenOrders(silent = true)
                    }
                }
            }
        }
    }

    private fun bootstrapSession() {
        val token = prefs.getToken()
        val cachedUser = prefs.getUser()
        val baseUrl = prefs.getServerUrl()
        if (token == null || cachedUser == null) {
            _uiState.update { it.copy(restoringSession = false, user = null) }
            testServerHealth(baseUrl)
            return
        }

        viewModelScope.launch {
            try {
                val liveUser = api.fetchMe(baseUrl, token)
                prefs.saveSession(token, liveUser)
                _uiState.update { it.copy(restoringSession = false, user = liveUser, loginError = null) }
                connectAndLoad(baseUrl, token)
            } catch (e: ApiException) {
                if (e.code == 401 || e.code == 403) {
                    prefs.clearSession()
                    _uiState.update { it.copy(restoringSession = false, user = null) }
                } else {
                    // Offline/LAN temporary glitch: preserve session so closing & reopening still recovers cleanly
                    _uiState.update {
                        it.copy(
                            restoringSession = false,
                            user = cachedUser,
                            queueError = e.message,
                        )
                    }
                    connectAndLoad(baseUrl, token)
                }
            }
        }
    }

    fun onAppResumed() {
        val token = prefs.getToken() ?: return
        val st = _uiState.value
        if (st.user != null) {
            if (st.socketState != SocketConnState.CONNECTED) {
                socketManager.connect(st.serverUrl, token)
            }
            refreshKitchenOrders(silent = true)
        }
    }

    fun openServerDialog(show: Boolean) {
        _uiState.update { it.copy(showServerDialog = show) }
        if (show) {
            testServerHealth(_uiState.value.serverUrl)
        }
    }

    fun testServerHealth(rawUrl: String) {
        val cleanUrl = ChefPrefs.normalizeServerUrl(rawUrl)
        viewModelScope.launch {
            _uiState.update { it.copy(checkingHealth = true) }
            val info = api.checkHealth(cleanUrl)
            _uiState.update { st ->
                val offset = info.serverNowMs?.let { it - System.currentTimeMillis() } ?: st.serverClockOffsetMs
                st.copy(
                    checkingHealth = false,
                    healthInfo = info,
                    serverClockOffsetMs = offset,
                )
            }
        }
    }

    fun updateServerUrl(rawUrl: String) {
        val cleanUrl = ChefPrefs.normalizeServerUrl(rawUrl)
        prefs.setServerUrl(cleanUrl)
        _uiState.update { it.copy(serverUrl = cleanUrl, showServerDialog = false, loginError = null, queueError = null) }
        testServerHealth(cleanUrl)
        val token = prefs.getToken()
        if (_uiState.value.user != null && token != null) {
            socketManager.connect(cleanUrl, token)
            refreshKitchenOrders(silent = false)
        }
    }

    fun login(chefId: String, password: String) {
        if (chefId.isBlank() || password.isBlank()) {
            _uiState.update { it.copy(loginError = "Please enter both Chef ID and Password.") }
            return
        }
        val baseUrl = _uiState.value.serverUrl
        viewModelScope.launch {
            _uiState.update { it.copy(loggingIn = true, loginError = null) }
            try {
                val res = api.login(baseUrl, chefId, password)
                prefs.saveSession(res.token, res.user)
                initialFetchDone = false
                knownOrderIds.clear()
                _uiState.update {
                    it.copy(
                        loggingIn = false,
                        user = res.user,
                        loginError = null,
                        queueError = null,
                    )
                }
                connectAndLoad(baseUrl, res.token)
            } catch (e: ApiException) {
                _uiState.update { it.copy(loggingIn = false, loginError = e.message) }
            }
        }
    }

    fun logout() {
        socketManager.disconnect()
        prefs.clearSession()
        knownOrderIds.clear()
        initialFetchDone = false
        _uiState.update {
            it.copy(
                user = null,
                orders = emptyList(),
                queueError = null,
                actionBanner = null,
                inFlightItemKeys = emptySet(),
            )
        }
    }

    private fun connectAndLoad(baseUrl: String, token: String) {
        socketManager.connect(baseUrl, token)
        refreshKitchenOrders(silent = false)
    }

    fun refreshKitchenOrders(silent: Boolean) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(loadingOrders = true) }
            }
            try {
                val result = api.fetchKitchenOrders(baseUrl, token)
                val incomingIds = result.orders.map { it.order.id }.toSet()
                val newArrivals = if (initialFetchDone) {
                    result.orders.filter { it.order.id !in knownOrderIds }
                } else {
                    emptyList()
                }
                val unackedIds = result.orders
                    .filter { it.order.chefReceivedAt == null }
                    .map { it.order.id }
                if (unackedIds.isNotEmpty()) {
                    launch {
                        try {
                            api.ackKitchenReceived(baseUrl, token, unackedIds)
                        } catch (_: Exception) {
                        }
                    }
                }
                knownOrderIds.clear()
                knownOrderIds.addAll(incomingIds)
                initialFetchDone = true

                if (newArrivals.isNotEmpty()) {
                    playNewOrderAlert()
                }

                _uiState.update { st ->
                    val offset = result.serverNowMs?.let { it - System.currentTimeMillis() }
                        ?: st.serverClockOffsetMs
                    st.copy(
                        loadingOrders = false,
                        orders = sortKitchenOrders(result.orders),
                        queueError = null,
                        serverClockOffsetMs = offset,
                        actionBanner = if (newArrivals.isNotEmpty()) {
                            "New order confirmed for kitchen: ${newArrivals.joinToString { it.order.orderCode }}"
                        } else {
                            st.actionBanner
                        },
                    )
                }
            } catch (e: ApiException) {
                if (e.code == 401 || e.code == 403) {
                    logout()
                    _uiState.update { it.copy(loginError = "Session expired. Please sign in again.") }
                } else {
                    _uiState.update {
                        it.copy(loadingOrders = false, queueError = e.message)
                    }
                }
            }
        }
    }

    private fun handleRealtimeOrderUpdated(bundle: KitchenOrderUiBundle, serverNowMs: Long?) {
        val isNewOrder = bundle.order.id !in knownOrderIds
        knownOrderIds.add(bundle.order.id)
        if (isNewOrder && initialFetchDone) {
            playNewOrderAlert()
        }

        if (bundle.order.chefReceivedAt == null) {
            val token = prefs.getToken()
            if (token != null) {
                viewModelScope.launch {
                    try {
                        api.ackKitchenReceived(_uiState.value.serverUrl, token, listOf(bundle.order.id))
                    } catch (_: Exception) {
                    }
                }
            }
        }

        _uiState.update { st ->
            val updated = st.orders.toMutableList()
            val idx = updated.indexOfFirst { it.order.id == bundle.order.id }
            if (idx >= 0) {
                updated[idx] = bundle
            } else {
                updated.add(bundle)
            }
            val offset = serverNowMs?.let { it - System.currentTimeMillis() } ?: st.serverClockOffsetMs
            st.copy(
                orders = sortKitchenOrders(updated),
                queueError = null,
                serverClockOffsetMs = offset,
                actionBanner = if (isNewOrder && initialFetchDone) {
                    "Kitchen received ${bundle.order.orderCode}"
                } else {
                    st.actionBanner
                },
            )
        }
    }

    fun startItemPrep(orderId: String, itemId: String, itemName: String) {
        transitionItemKitchenStatus(
            orderId = orderId,
            itemId = itemId,
            itemName = itemName,
            targetStatus = "PREPARING",
            successLabel = "$itemName started cooking",
        )
    }

    fun markItemReady(orderId: String, itemId: String, itemName: String) {
        transitionItemKitchenStatus(
            orderId = orderId,
            itemId = itemId,
            itemName = itemName,
            targetStatus = "READY",
            successLabel = "$itemName marked Ready to Serve",
        )
    }

    private fun transitionItemKitchenStatus(
        orderId: String,
        itemId: String,
        itemName: String,
        targetStatus: String,
        successLabel: String,
    ) {
        val lockKey = "$orderId::$itemId"
        if (lockKey in _uiState.value.inFlightItemKeys) return
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl

        viewModelScope.launch {
            _uiState.update { st ->
                st.copy(inFlightItemKeys = st.inFlightItemKeys + lockKey, queueError = null)
            }
            try {
                val (updatedBundle, serverNowMs) = api.updateItemKitchenStatus(
                    baseUrl = baseUrl,
                    token = token,
                    orderId = orderId,
                    itemId = itemId,
                    targetStatus = targetStatus,
                )
                _uiState.update { st ->
                    val list = st.orders.map { if (it.order.id == orderId) updatedBundle else it }
                    val offset = serverNowMs?.let { it - System.currentTimeMillis() }
                        ?: st.serverClockOffsetMs
                    st.copy(
                        orders = sortKitchenOrders(list),
                        inFlightItemKeys = st.inFlightItemKeys - lockKey,
                        serverClockOffsetMs = offset,
                        actionBanner = successLabel,
                    )
                }
            } catch (e: ApiException) {
                _uiState.update { st ->
                    st.copy(
                        inFlightItemKeys = st.inFlightItemKeys - lockKey,
                        queueError = e.message,
                    )
                }
                refreshKitchenOrders(silent = true)
            }
        }
    }

    fun selectTab(tab: KitchenFilterTab) {
        _uiState.update { it.copy(selectedTab = tab) }
    }

    fun updateSearch(query: String) {
        _uiState.update { it.copy(searchQuery = query) }
    }

    fun dismissBanner() {
        _uiState.update { it.copy(actionBanner = null) }
    }

    fun toggleSound() {
        val next = !_uiState.value.soundEnabled
        prefs.setSoundEnabled(next)
        _uiState.update { it.copy(soundEnabled = next) }
    }

    private fun sortKitchenOrders(list: List<KitchenOrderUiBundle>): List<KitchenOrderUiBundle> {
        return list.sortedWith(
            compareBy<KitchenOrderUiBundle> { bundle ->
                when (bundle.order.orderStatus) {
                    "ACCEPTED" -> 0
                    "PREPARING" -> 1
                    else -> 2
                }
            }.thenBy { it.order.acceptedAt ?: it.order.createdAt ?: "" }
        )
    }

    private fun playNewOrderAlert() {
        if (!_uiState.value.soundEnabled) return
        try {
            ToneGenerator(AudioManager.STREAM_NOTIFICATION, 85).startTone(
                ToneGenerator.TONE_PROP_BEEP2,
                280
            )
        } catch (_: Exception) {
        }
        try {
            val ctx = getApplication<Application>()
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val mgr = ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                mgr?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator?.vibrate(VibrationEffect.createOneShot(180, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                vibrator?.vibrate(180)
            }
        } catch (_: Exception) {
        }
    }

    override fun onCleared() {
        socketManager.disconnect()
        super.onCleared()
    }
}
