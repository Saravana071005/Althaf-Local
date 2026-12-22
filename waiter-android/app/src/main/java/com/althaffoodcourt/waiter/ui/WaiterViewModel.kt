package com.althaffoodcourt.waiter.ui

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
import com.althaffoodcourt.waiter.data.CartEntry
import com.althaffoodcourt.waiter.data.MenuCategory
import com.althaffoodcourt.waiter.data.MenuProduct
import com.althaffoodcourt.waiter.data.ServerHealthInfo
import com.althaffoodcourt.waiter.data.ServerTimeUtils
import com.althaffoodcourt.waiter.data.SocketConnState
import com.althaffoodcourt.waiter.data.TableCardInfo
import com.althaffoodcourt.waiter.data.WaiterAlertItem
import com.althaffoodcourt.waiter.data.WaiterOrder
import com.althaffoodcourt.waiter.data.WaiterPrefs
import com.althaffoodcourt.waiter.data.WaiterUser
import com.althaffoodcourt.waiter.network.ApiException
import com.althaffoodcourt.waiter.network.WaiterApiClient
import com.althaffoodcourt.waiter.network.WaiterSocketManager
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

enum class WaiterTab(val label: String) {
    TABLES("Tables"),
    CREATE_ORDER("New Order"),
    MY_ORDERS("Orders"),
    ALERTS("Alerts"),
}

data class WaiterUiState(
    val serverUrl: String = "",
    val healthInfo: ServerHealthInfo? = null,
    val checkingHealth: Boolean = false,
    val restoringSession: Boolean = true,
    val user: WaiterUser? = null,
    val loggingIn: Boolean = false,
    val loginError: String? = null,
    val activeTab: WaiterTab = WaiterTab.TABLES,
    val tables: List<TableCardInfo> = emptyList(),
    val myOrders: List<WaiterOrder> = emptyList(),
    val completedOrdersCount: Int = 0,
    val servingDelayThresholdMinutes: Int = 8,
    val alerts: List<WaiterAlertItem> = emptyList(),
    val localAlerts: List<WaiterAlertItem> = emptyList(),
    val selectedTableNumber: Int? = null,
    val categories: List<MenuCategory> = emptyList(),
    val products: List<MenuProduct> = emptyList(),
    val selectedCategoryId: String? = null,
    val menuSearch: String = "",
    val cart: Map<String, CartEntry> = emptyMap(),
    val customerName: String = "",
    val customerMobile: String = "",
    val customerNote: String = "",
    val submittingOrder: Boolean = false,
    val loadingDashboard: Boolean = false,
    val loadingMenu: Boolean = false,
    val showQrScanner: Boolean = false,
    val scanningQr: Boolean = false,
    val qrError: String? = null,
    val inFlightServeKeys: Set<String> = emptySet(),
    val inFlightCancelIds: Set<String> = emptySet(),
    val errorBanner: String? = null,
    val successBanner: String? = null,
    val socketState: SocketConnState = SocketConnState.DISCONNECTED,
    val soundEnabled: Boolean = true,
    val serverClockOffsetMs: Long = 0L,
)

class WaiterViewModel(application: Application) : AndroidViewModel(application) {
    private val prefs = WaiterPrefs(application)
    private val api = WaiterApiClient()
    private var pendingClientRequestId: String = UUID.randomUUID().toString()
    private var refreshJob: Job? = null
    private var debouncedRefreshJob: Job? = null
    private var menuJob: Job? = null
    private var lastDashboardFetchMs: Long = 0L
    private var lastMenuFetchMs: Long = 0L

    private val _tickerFlow = MutableStateFlow(System.currentTimeMillis())
    val tickerFlow: StateFlow<Long> = _tickerFlow.asStateFlow()

    private val _uiState = MutableStateFlow(
        WaiterUiState(
            serverUrl = prefs.getServerUrl(),
            soundEnabled = prefs.isSoundEnabled(),
            user = prefs.getUser(),
        )
    )
    val uiState: StateFlow<WaiterUiState> = _uiState.asStateFlow()

    private val socketManager = WaiterSocketManager(
        onStateChanged = { state, _ ->
            _uiState.update { it.copy(socketState = state) }
            if (state == SocketConnState.CONNECTED && (System.currentTimeMillis() - lastDashboardFetchMs) > 2500L) {
                scheduleCoalescedDashboardRefresh(delayMs = 150L)
            }
        },
        onRealtimeSignal = { evt, payload ->
            handleSocketSignal(evt, payload)
        },
    )

    init {
        startTimersAndPolling()
        bootstrapSession()
    }

    private fun startTimersAndPolling() {
        // Dedicated 1s ticker updates only timer leaf text without recomposing tables/menu/orders
        viewModelScope.launch {
            while (true) {
                delay(1000L)
                _tickerFlow.value = System.currentTimeMillis()
            }
        }
        viewModelScope.launch {
            var tick = 0
            while (true) {
                delay(5000L)
                tick += 1
                val st = _uiState.value
                if (st.user != null && prefs.getToken() != null) {
                    val shouldPoll = st.socketState != SocketConnState.CONNECTED || (tick % 4 == 0)
                    if (shouldPoll) {
                        refreshDashboard(silent = true)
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
                _uiState.update { it.copy(restoringSession = false, user = liveUser) }
                connectAndLoad(baseUrl, token)
            } catch (e: ApiException) {
                if (e.code == 401 || e.code == 403) {
                    prefs.clearSession()
                    _uiState.update { it.copy(restoringSession = false, user = null) }
                } else {
                    _uiState.update {
                        it.copy(restoringSession = false, user = cachedUser, errorBanner = e.message)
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
            refreshDashboard(silent = true)
        }
    }

    fun testServerHealth(rawUrl: String = _uiState.value.serverUrl) {
        val cleanUrl = WaiterPrefs.normalizeServerUrl(rawUrl)
        viewModelScope.launch {
            _uiState.update { it.copy(checkingHealth = true) }
            val info = api.checkHealth(cleanUrl)
            _uiState.update { st ->
                val offset = info.serverNowMs?.let { it - System.currentTimeMillis() } ?: st.serverClockOffsetMs
                st.copy(checkingHealth = false, healthInfo = info, serverClockOffsetMs = offset)
            }
        }
    }

    fun login(waiterId: String, password: String) {
        if (waiterId.isBlank() || password.isBlank()) {
            _uiState.update { it.copy(loginError = "Please enter both Waiter ID and Password.") }
            return
        }
        val baseUrl = _uiState.value.serverUrl
        viewModelScope.launch {
            _uiState.update { it.copy(loggingIn = true, loginError = null) }
            try {
                val res = api.login(baseUrl, waiterId, password)
                prefs.saveSession(res.token, res.user)
                _uiState.update {
                    it.copy(loggingIn = false, user = res.user, loginError = null, errorBanner = null)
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
        _uiState.update {
            it.copy(
                user = null,
                tables = emptyList(),
                myOrders = emptyList(),
                cart = emptyMap(),
                selectedTableNumber = null,
                errorBanner = null,
                successBanner = null,
            )
        }
    }

    private fun connectAndLoad(baseUrl: String, token: String) {
        socketManager.connect(baseUrl, token)
        refreshDashboard(silent = false)
    }

    fun refreshDashboard(silent: Boolean) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        if (silent && refreshJob?.isActive == true) return
        if (!silent) {
            refreshJob?.cancel()
        }
        refreshJob = viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(loadingDashboard = true) }
            }
            try {
                val res = api.fetchDashboard(baseUrl, token)
                lastDashboardFetchMs = System.currentTimeMillis()
                _uiState.update { st ->
                    val offset = res.serverNowMs?.let { it - System.currentTimeMillis() }
                        ?: st.serverClockOffsetMs
                    st.copy(
                        loadingDashboard = false,
                        tables = res.tables,
                        myOrders = res.myOrders,
                        completedOrdersCount = res.completedOrdersCount,
                        servingDelayThresholdMinutes = res.servingDelayThresholdMinutes,
                        alerts = res.notifications,
                        serverClockOffsetMs = offset,
                        errorBanner = if (silent) st.errorBanner else null,
                    )
                }
            } catch (e: ApiException) {
                if (e.code == 401 || e.code == 403) {
                    logout()
                    _uiState.update { it.copy(loginError = "Session expired. Please sign in again.") }
                } else {
                    _uiState.update { it.copy(loadingDashboard = false, errorBanner = e.message) }
                }
            }
        }
    }

    fun selectTab(tab: WaiterTab) {
        _uiState.update { it.copy(activeTab = tab) }
        if (tab == WaiterTab.CREATE_ORDER && _uiState.value.selectedTableNumber != null && _uiState.value.products.isEmpty()) {
            loadTableMenu(_uiState.value.selectedTableNumber!!)
        }
    }

    fun openQrScanner(show: Boolean) {
        _uiState.update { it.copy(showQrScanner = show, qrError = null, scanningQr = false) }
    }

    fun handleQrScanned(qrValue: String) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        viewModelScope.launch {
            _uiState.update { it.copy(scanningQr = true, qrError = null) }
            try {
                val tblNum = api.scanQrCode(baseUrl, token, qrValue)
                _uiState.update {
                    it.copy(
                        scanningQr = false,
                        showQrScanner = false,
                        qrError = null,
                        selectedTableNumber = tblNum,
                        activeTab = WaiterTab.CREATE_ORDER,
                        successBanner = "Scanned & assigned Table 0$tblNum",
                    )
                }
                refreshDashboard(silent = true)
                loadTableMenu(tblNum)
            } catch (e: ApiException) {
                _uiState.update { it.copy(scanningQr = false, qrError = e.message) }
            }
        }
    }

    private fun scheduleCoalescedDashboardRefresh(delayMs: Long = 300L) {
        debouncedRefreshJob?.cancel()
        debouncedRefreshJob = viewModelScope.launch {
            delay(delayMs)
            refreshDashboard(silent = true)
        }
    }

    fun selectAndOpenTable(tableNumber: Int) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        val hasWarmMenu = _uiState.value.products.isNotEmpty() &&
            (System.currentTimeMillis() - lastMenuFetchMs) < 30_000L

        val uiStartNs = System.nanoTime()
        menuJob?.cancel()
        if (hasWarmMenu) {
            // Instant UI tab switch (<5ms) while selecting table + refreshing offers in 1 HTTP call
            _uiState.update {
                it.copy(
                    selectedTableNumber = tableNumber,
                    activeTab = WaiterTab.CREATE_ORDER,
                    loadingMenu = false,
                    errorBanner = null,
                )
            }
            Log.d("WaiterPerf", "UI selectAndOpenTable(warm) in ${"%.2f".format((System.nanoTime() - uiStartNs) / 1e6)}ms")
        } else {
            _uiState.update {
                it.copy(
                    selectedTableNumber = tableNumber,
                    activeTab = WaiterTab.CREATE_ORDER,
                    loadingMenu = true,
                    errorBanner = null,
                )
            }
        }

        menuJob = viewModelScope.launch {
            try {
                val menu = api.selectTableWithMenu(baseUrl, token, tableNumber)
                lastMenuFetchMs = System.currentTimeMillis()
                _uiState.update { st ->
                    val offset = menu.serverNowMs?.let { it - System.currentTimeMillis() }
                        ?: st.serverClockOffsetMs
                    st.copy(
                        loadingMenu = false,
                        selectedTableNumber = tableNumber,
                        activeTab = WaiterTab.CREATE_ORDER,
                        categories = menu.categories,
                        products = menu.products,
                        serverClockOffsetMs = offset,
                    )
                }
                scheduleCoalescedDashboardRefresh(delayMs = 250L)
            } catch (e: ApiException) {
                _uiState.update { it.copy(loadingMenu = false, errorBanner = e.message) }
            }
        }
    }

    fun loadTableMenu(tableNumber: Int) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        menuJob?.cancel()
        menuJob = viewModelScope.launch {
            _uiState.update { it.copy(loadingMenu = true, errorBanner = null) }
            try {
                val menu = api.fetchTableMenuAndOrders(baseUrl, token, tableNumber)
                lastMenuFetchMs = System.currentTimeMillis()
                _uiState.update { st ->
                    val offset = menu.serverNowMs?.let { it - System.currentTimeMillis() }
                        ?: st.serverClockOffsetMs
                    st.copy(
                        loadingMenu = false,
                        categories = menu.categories,
                        products = menu.products,
                        serverClockOffsetMs = offset,
                    )
                }
            } catch (e: ApiException) {
                _uiState.update { it.copy(loadingMenu = false, errorBanner = e.message) }
            }
        }
    }

    fun selectCategory(categoryId: String?) {
        _uiState.update { it.copy(selectedCategoryId = categoryId) }
    }

    fun updateMenuSearch(query: String) {
        _uiState.update { it.copy(menuSearch = query) }
    }

    fun addProductToCart(product: MenuProduct) {
        val stStatus = product.availabilityStatus.uppercase()
        if (stStatus == "OUT_OF_STOCK" || stStatus == "UNAVAILABLE") return
        _uiState.update { st ->
            val next = st.cart.toMutableMap()
            val cur = next[product.id]
            next[product.id] = CartEntry(product = product, quantity = (cur?.quantity ?: 0) + 1)
            st.copy(cart = next)
        }
    }

    fun decrementProductFromCart(productId: String) {
        _uiState.update { st ->
            val next = st.cart.toMutableMap()
            val cur = next[productId] ?: return@update st
            if (cur.quantity <= 1) {
                next.remove(productId)
            } else {
                next[productId] = cur.copy(quantity = cur.quantity - 1)
            }
            st.copy(cart = next)
        }
    }

    fun clearCart() {
        pendingClientRequestId = UUID.randomUUID().toString()
        _uiState.update {
            it.copy(
                cart = emptyMap(),
                customerName = "",
                customerMobile = "",
                customerNote = "",
            )
        }
    }

    fun updateCustomerFields(name: String? = null, mobile: String? = null, note: String? = null) {
        _uiState.update { st ->
            st.copy(
                customerName = name ?: st.customerName,
                customerMobile = mobile ?: st.customerMobile,
                customerNote = note ?: st.customerNote,
            )
        }
    }

    fun submitOrder() {
        val st = _uiState.value
        if (st.submittingOrder) return
        val tableNum = st.selectedTableNumber
        if (tableNum == null) {
            _uiState.update { it.copy(errorBanner = "Please select a Table first.") }
            return
        }
        if (st.cart.isEmpty()) {
            _uiState.update { it.copy(errorBanner = "Please add at least one food item to submit.") }
            return
        }
        val token = prefs.getToken() ?: return
        val baseUrl = st.serverUrl
        val orderItems = st.cart.values.map { it.product.id to it.quantity }

        viewModelScope.launch {
            _uiState.update { it.copy(submittingOrder = true, errorBanner = null) }
            try {
                val created = api.submitOrder(
                    baseUrl = baseUrl,
                    token = token,
                    tableNumber = tableNum,
                    items = orderItems,
                    customerName = st.customerName,
                    customerMobile = st.customerMobile,
                    customerNote = st.customerNote,
                    clientRequestId = pendingClientRequestId,
                )
                pendingClientRequestId = UUID.randomUUID().toString()
                _uiState.update { cur ->
                    val updatedList = listOf(created) + cur.myOrders.filterNot { it.id == created.id }
                    cur.copy(
                        submittingOrder = false,
                        cart = emptyMap(),
                        customerName = "",
                        customerMobile = "",
                        customerNote = "",
                        myOrders = updatedList,
                        activeTab = WaiterTab.MY_ORDERS,
                        successBanner = "Order ${created.orderCode} sent to Admin for confirmation (Table 0$tableNum).",
                    )
                }
                refreshDashboard(silent = true)
            } catch (e: ApiException) {
                _uiState.update { it.copy(submittingOrder = false, errorBanner = e.message) }
            }
        }
    }

    fun markItemServed(orderId: String, itemId: String, itemName: String) {
        val key = "$orderId::$itemId"
        if (key in _uiState.value.inFlightServeKeys) return
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl

        viewModelScope.launch {
            _uiState.update { it.copy(inFlightServeKeys = it.inFlightServeKeys + key, errorBanner = null) }
            try {
                val updated = api.markItemServed(baseUrl, token, orderId, itemId)
                _uiState.update { cur ->
                    cur.copy(
                        inFlightServeKeys = cur.inFlightServeKeys - key,
                        myOrders = cur.myOrders.map { if (it.id == updated.id) updated else it },
                        successBanner = "$itemName marked Served.",
                    )
                }
                refreshDashboard(silent = true)
            } catch (e: ApiException) {
                _uiState.update { it.copy(inFlightServeKeys = it.inFlightServeKeys - key, errorBanner = e.message) }
            }
        }
    }

    fun cancelOrder(orderId: String, orderCode: String) {
        if (orderId in _uiState.value.inFlightCancelIds) return
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl

        viewModelScope.launch {
            _uiState.update { it.copy(inFlightCancelIds = it.inFlightCancelIds + orderId, errorBanner = null) }
            try {
                val updated = api.cancelOrder(baseUrl, token, orderId, "Cancelled by waiter")
                _uiState.update { cur ->
                    cur.copy(
                        inFlightCancelIds = cur.inFlightCancelIds - orderId,
                        myOrders = cur.myOrders.map { if (it.id == updated.id) updated else it },
                        successBanner = "Order $orderCode cancelled.",
                    )
                }
                refreshDashboard(silent = true)
            } catch (e: ApiException) {
                _uiState.update { it.copy(inFlightCancelIds = it.inFlightCancelIds - orderId, errorBanner = e.message) }
            }
        }
    }

    fun acknowledgeAlert(alert: WaiterAlertItem) {
        if (alert.isLocal) {
            _uiState.update { cur -> cur.copy(localAlerts = cur.localAlerts.filterNot { it.id == alert.id }) }
            return
        }
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        viewModelScope.launch {
            try {
                api.acknowledgeNotification(baseUrl, token, alert.id)
                _uiState.update { cur -> cur.copy(alerts = cur.alerts.filterNot { it.id == alert.id }) }
            } catch (_: Exception) {
            }
        }
    }

    fun dismissBanners() {
        _uiState.update { it.copy(errorBanner = null, successBanner = null) }
    }

    fun toggleSound() {
        val next = !_uiState.value.soundEnabled
        prefs.setSoundEnabled(next)
        _uiState.update { it.copy(soundEnabled = next) }
    }

    private fun handleSocketSignal(eventName: String, payload: JSONObject?) {
        val signalStartNs = System.nanoTime()
        val serverNowIso = payload?.optString("serverNow", "")?.takeIf { it.isNotBlank() }
            ?: payload?.optString("emittedAt", "")
        val parsedServerNowMs = ServerTimeUtils.parseIsoMs(serverNowIso)
        if (parsedServerNowMs != null) {
            _uiState.update { it.copy(serverClockOffsetMs = parsedServerNowMs - System.currentTimeMillis()) }
        }

        val orderCode = payload?.optString("orderCode", "")?.takeIf { it.isNotBlank() }
        val orderId = payload?.optString("orderId", "")?.takeIf { it.isNotBlank() }
        val tblNum = if (payload != null && !payload.isNull("tableNumber")) payload.optInt("tableNumber") else null

        // Optimistically patch in-memory order/item state immediately (<2ms) before debounced server sync
        when (eventName) {
            "waiter:order:confirmed" -> {
                if (orderId != null) {
                    _uiState.update { st ->
                        st.copy(
                            myOrders = st.myOrders.map { ord ->
                                if (ord.id == orderId) {
                                    ord.copy(
                                        orderStatus = "ACCEPTED",
                                        acceptedAt = payload.optString("acceptedAt", "").ifBlank { ord.acceptedAt },
                                        kitchenSentAt = payload.optString("kitchenSentAt", "").ifBlank { ord.kitchenSentAt },
                                        items = ord.items.map { it.copy(itemStatus = if (it.itemStatus == "PENDING") "CONFIRMED" else it.itemStatus) },
                                    )
                                } else ord
                            }
                        )
                    }
                }
                playAlert(urgent = false)
                val msg = "Order ${orderCode ?: ""} confirmed by Admin • Sent to Kitchen"
                pushLocalAlert("Admin Confirmed", msg, "CONFIRMED", tblNum, orderCode)
            }
            "waiter:order:rejected" -> {
                val reason = payload?.optString("rejectedReason", "").orEmpty()
                if (orderId != null) {
                    _uiState.update { st ->
                        st.copy(
                            myOrders = st.myOrders.map { ord ->
                                if (ord.id == orderId) {
                                    ord.copy(
                                        orderStatus = "REJECTED",
                                        rejectedReason = reason,
                                        items = ord.items.map { it.copy(itemStatus = "CANCELLED") },
                                    )
                                } else ord
                            }
                        )
                    }
                }
                playAlert(urgent = true)
                val msg = "Order ${orderCode ?: ""} rejected by Admin${if (reason.isNotBlank()) ": $reason" else ""}"
                pushLocalAlert("Order Rejected", msg, "REJECTED", tblNum, orderCode)
            }
            "waiter:item:ready" -> {
                val itemObj = payload?.optJSONObject("item")
                val itemName = itemObj?.optString("productName", "Dish") ?: "Dish"
                val readyItemId = itemObj?.optString("itemId", "")?.takeIf { it.isNotBlank() }
                if (orderId != null && readyItemId != null) {
                    _uiState.update { st ->
                        st.copy(
                            myOrders = st.myOrders.map { ord ->
                                if (ord.id == orderId) {
                                    ord.copy(
                                        items = ord.items.map { it ->
                                            if (it.itemId == readyItemId) {
                                                it.copy(
                                                    itemStatus = "READY",
                                                    kitchenReadyAt = itemObj.optString("kitchenReadyAt", "").ifBlank { it.kitchenReadyAt },
                                                )
                                            } else it
                                        }
                                    )
                                } else ord
                            }
                        )
                    }
                }
                playAlert(urgent = true)
                val tablePrefix = if (tblNum != null) "Table 0$tblNum • " else ""
                val msg = "$tablePrefix$itemName is READY TO SERVE (${orderCode ?: ""})"
                pushLocalAlert("Dish Ready", msg, "READY", tblNum, orderCode)
            }
            "waiter:order:updated" -> {
                val nextStatus = payload?.optString("orderStatus", "")?.takeIf { it.isNotBlank() }
                if (orderId != null && nextStatus != null) {
                    _uiState.update { st ->
                        st.copy(
                            myOrders = st.myOrders.map { ord ->
                                if (ord.id == orderId) ord.copy(orderStatus = nextStatus) else ord
                            }
                        )
                    }
                }
            }
            "notification:created" -> {
                playAlert(urgent = true)
            }
        }
        Log.d("WaiterPerf", "UI socket $eventName applied in ${"%.2f".format((System.nanoTime() - signalStartNs) / 1e6)}ms")
        scheduleCoalescedDashboardRefresh(delayMs = 300L)
    }

    private fun pushLocalAlert(title: String, msg: String, type: String, tableNumber: Int?, orderCode: String?) {
        val item = WaiterAlertItem(
            id = "local-${UUID.randomUUID()}",
            title = title,
            message = msg,
            type = type,
            tableNumber = tableNumber,
            orderCode = orderCode,
            createdAt = null,
            isLocal = true,
        )
        _uiState.update { st ->
            st.copy(
                localAlerts = (listOf(item) + st.localAlerts).take(20),
                successBanner = if (type != "REJECTED") msg else null,
                errorBanner = if (type == "REJECTED") msg else st.errorBanner,
            )
        }
    }

    private fun playAlert(urgent: Boolean) {
        if (!_uiState.value.soundEnabled) return
        viewModelScope.launch(Dispatchers.Default) {
            try {
                val tg = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90)
                tg.startTone(
                    if (urgent) ToneGenerator.TONE_PROP_BEEP2 else ToneGenerator.TONE_PROP_ACK,
                    300,
                )
                delay(340L)
                tg.release()
            } catch (_: Exception) {
            }
            try {
                val ctx = getApplication<Application>()
                val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator?.vibrate(VibrationEffect.createOneShot(if (urgent) 260 else 150, VibrationEffect.DEFAULT_AMPLITUDE))
                } else {
                    @Suppress("DEPRECATION")
                    vibrator?.vibrate(if (urgent) 260 else 150)
                }
            } catch (_: Exception) {
            }
        }
    }

    override fun onCleared() {
        socketManager.disconnect()
        super.onCleared()
    }
}
