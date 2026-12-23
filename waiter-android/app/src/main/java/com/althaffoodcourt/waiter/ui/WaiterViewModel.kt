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
import com.althaffoodcourt.waiter.BuildConfig
import com.althaffoodcourt.waiter.data.BillGroupSummary
import com.althaffoodcourt.waiter.data.CartEntry
import com.althaffoodcourt.waiter.data.MenuCategory
import com.althaffoodcourt.waiter.data.MenuProduct
import com.althaffoodcourt.waiter.data.SeatInfo
import com.althaffoodcourt.waiter.data.ServerHealthInfo
import com.althaffoodcourt.waiter.data.ServerTimeUtils
import com.althaffoodcourt.waiter.data.SocketConnState
import com.althaffoodcourt.waiter.data.TableCardInfo
import com.althaffoodcourt.waiter.data.TableSessionSummary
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
import java.util.concurrent.atomic.AtomicBoolean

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
    val selectedTableStatus: String = "AVAILABLE",
    val selectedTableSeatCount: Int = 4,
    val selectedTableSeats: List<SeatInfo> = emptyList(),
    val selectedTableBillGroups: List<BillGroupSummary> = emptyList(),
    val selectedBillGroupId: String? = null,
    val selectedFirstBillSeatIds: Set<String> = setOf("S1"),
    val selectedTableSession: TableSessionSummary? = null,
    val showAddFoodMenu: Boolean = true,
    val showCreateBillGroupDialog: Boolean = false,
    val creatingBillGroup: Boolean = false,
    val billGroupError: String? = null,
    val moveSeatSource: SeatInfo? = null,
    val movingSeat: Boolean = false,
    val showReleaseDialog: Boolean = false,
    val releasingTable: Boolean = false,
    val releaseError: String? = null,
    val cancelTargetOrder: WaiterOrder? = null,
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
    private var pendingBillGroupRequestId: String = UUID.randomUUID().toString()
    private var refreshJob: Job? = null
    private var debouncedRefreshJob: Job? = null
    private var debouncedTableRefreshJob: Job? = null
    private var menuJob: Job? = null
    private var lastDashboardFetchMs: Long = 0L
    private var lastMenuFetchMs: Long = 0L
    @Volatile
    private var isAppForeground: Boolean = true
    @Volatile
    private var hadSocketDisconnect: Boolean = false
    private val alertInFlight = AtomicBoolean(false)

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
        okHttpClient = api.socketOkHttpClient,
        onStateChanged = { state, _ ->
            _uiState.update { it.copy(socketState = state) }
            if (state == SocketConnState.DISCONNECTED || state == SocketConnState.ERROR) {
                hadSocketDisconnect = true
            } else if (state == SocketConnState.CONNECTED) {
                val shouldSync = hadSocketDisconnect ||
                    (System.currentTimeMillis() - lastDashboardFetchMs) > 2500L
                hadSocketDisconnect = false
                if (shouldSync) {
                    scheduleCoalescedDashboardRefresh(delayMs = 150L)
                    _uiState.value.selectedTableNumber?.let { curTbl ->
                        scheduleCoalescedTableRefresh(curTbl, delayMs = 200L)
                    }
                }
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
        // Dedicated 1s ticker updates only timer leaf text while app is in foreground
        viewModelScope.launch {
            while (true) {
                delay(1000L)
                if (isAppForeground && _uiState.value.user != null) {
                    _tickerFlow.value = System.currentTimeMillis()
                }
            }
        }
        viewModelScope.launch {
            var tick = 0
            while (true) {
                delay(5000L)
                if (!isAppForeground) continue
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

        // Unblock dashboard & connect socket immediately using cached session; verify token in parallel
        _uiState.update { it.copy(restoringSession = false, user = cachedUser) }
        connectAndLoad(baseUrl, token)

        viewModelScope.launch {
            try {
                val liveUser = api.fetchMe(baseUrl, token)
                prefs.saveSession(token, liveUser)
                _uiState.update { it.copy(user = liveUser) }
            } catch (e: ApiException) {
                if (e.code == 401 || e.code == 403) {
                    logout()
                    _uiState.update { it.copy(loginError = "Session expired. Please sign in again.") }
                } else {
                    _uiState.update { it.copy(errorBanner = e.message) }
                }
            }
        }
    }

    fun onAppResumed() {
        isAppForeground = true
        _tickerFlow.value = System.currentTimeMillis()
        val token = prefs.getToken() ?: return
        val st = _uiState.value
        if (!st.restoringSession && st.user != null) {
            if (st.socketState != SocketConnState.CONNECTED) {
                socketManager.connect(st.serverUrl, token)
            }
            if ((System.currentTimeMillis() - lastDashboardFetchMs) > 2000L || st.socketState != SocketConnState.CONNECTED) {
                refreshDashboard(silent = true)
            }
        }
    }

    fun onAppPaused() {
        isAppForeground = false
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
        refreshJob?.cancel()
        debouncedRefreshJob?.cancel()
        debouncedTableRefreshJob?.cancel()
        menuJob?.cancel()
        lastDashboardFetchMs = 0L
        lastMenuFetchMs = 0L
        hadSocketDisconnect = false
        socketManager.disconnect()
        prefs.clearSession()
        _uiState.update {
            it.copy(
                user = null,
                tables = emptyList(),
                myOrders = emptyList(),
                alerts = emptyList(),
                localAlerts = emptyList(),
                cart = emptyMap(),
                selectedTableNumber = null,
                selectedTableSeats = emptyList(),
                selectedTableBillGroups = emptyList(),
                selectedBillGroupId = null,
                selectedTableSession = null,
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
            loadTableMenu(_uiState.value.selectedTableNumber!!, silent = true)
        }
    }

    private fun scheduleCoalescedDashboardRefresh(delayMs: Long = 300L) {
        debouncedRefreshJob?.cancel()
        debouncedRefreshJob = viewModelScope.launch {
            delay(delayMs)
            refreshDashboard(silent = true)
        }
    }

    private fun scheduleCoalescedTableRefresh(tableNumber: Int, delayMs: Long = 280L) {
        debouncedTableRefreshJob?.cancel()
        debouncedTableRefreshJob = viewModelScope.launch {
            delay(delayMs)
            if (_uiState.value.selectedTableNumber == tableNumber) {
                loadTableMenu(tableNumber, silent = true)
            }
        }
    }

    fun selectAndOpenTable(tableNumber: Int) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        val existingTbl = _uiState.value.tables.find { it.tableNumber == tableNumber }
        val hasActive = existingTbl?.activeOrders?.isNotEmpty() == true ||
            existingTbl?.currentSession != null ||
            existingTbl?.billGroups?.isNotEmpty() == true
        val hasWarmMenu = _uiState.value.products.isNotEmpty() &&
            (System.currentTimeMillis() - lastMenuFetchMs) < 90_000L

        val uiStartNs = if (BuildConfig.DEBUG) System.nanoTime() else 0L
        menuJob?.cancel()
        val firstOpenBgId = existingTbl?.billGroups?.firstOrNull { it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING") }?.id
        if (hasWarmMenu) {
            // Instant UI tab switch (<5ms) while selecting table + refreshing offers in 1 HTTP call
            _uiState.update {
                it.copy(
                    selectedTableNumber = tableNumber,
                    selectedTableStatus = existingTbl?.currentStatus ?: if (hasActive) "OCCUPIED" else "AVAILABLE",
                    selectedTableSeatCount = existingTbl?.seatCount ?: 4,
                    selectedTableSeats = existingTbl?.seats.orEmpty(),
                    selectedTableBillGroups = existingTbl?.billGroups.orEmpty(),
                    selectedBillGroupId = firstOpenBgId,
                    selectedFirstBillSeatIds = setOf("S1"),
                    selectedTableSession = existingTbl?.currentSession,
                    showAddFoodMenu = !hasActive,
                    activeTab = WaiterTab.CREATE_ORDER,
                    loadingMenu = false,
                    errorBanner = null,
                )
            }
            if (BuildConfig.DEBUG) {
                Log.d("WaiterPerf", "UI selectAndOpenTable(warm) in ${"%.2f".format((System.nanoTime() - uiStartNs) / 1e6)}ms")
            }
        } else {
            _uiState.update {
                it.copy(
                    selectedTableNumber = tableNumber,
                    selectedTableStatus = existingTbl?.currentStatus ?: if (hasActive) "OCCUPIED" else "AVAILABLE",
                    selectedTableSeatCount = existingTbl?.seatCount ?: 4,
                    selectedTableSeats = existingTbl?.seats.orEmpty(),
                    selectedTableBillGroups = existingTbl?.billGroups.orEmpty(),
                    selectedBillGroupId = firstOpenBgId,
                    selectedFirstBillSeatIds = setOf("S1"),
                    selectedTableSession = existingTbl?.currentSession,
                    showAddFoodMenu = !hasActive,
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
                    val stillSelected = st.selectedTableNumber == tableNumber
                    val updatedTables = st.tables.map { tbl ->
                        if (tbl.tableNumber == tableNumber) {
                            tbl.copy(
                                seatCount = menu.seatCount,
                                seats = menu.seats,
                                billGroups = menu.billGroups,
                                currentStatus = menu.currentStatus,
                                currentSession = menu.currentSession ?: tbl.currentSession,
                                activeOrders = menu.activeOrders,
                                orderCount = menu.activeOrders.size,
                            )
                        } else tbl
                    }
                    if (!stillSelected) {
                        return@update st.copy(
                            categories = menu.categories,
                            products = menu.products,
                            tables = updatedTables,
                            serverClockOffsetMs = offset,
                        )
                    }
                    val liveActiveFound = menu.activeOrders.isNotEmpty() || menu.currentSession != null || menu.billGroups.isNotEmpty()
                    val keepAddMenu = st.cart.isNotEmpty() || (st.showAddFoodMenu && !liveActiveFound)
                    val openBgIds = menu.billGroups.filter { it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING") }.map { it.id }
                    val resolvedBgId = st.selectedBillGroupId?.takeIf { it in openBgIds } ?: openBgIds.firstOrNull()
                    st.copy(
                        loadingMenu = false,
                        selectedTableNumber = tableNumber,
                        selectedTableStatus = menu.currentStatus,
                        selectedTableSeatCount = menu.seatCount,
                        selectedTableSeats = menu.seats,
                        selectedTableBillGroups = menu.billGroups,
                        selectedBillGroupId = resolvedBgId,
                        selectedTableSession = menu.currentSession,
                        showAddFoodMenu = keepAddMenu,
                        activeTab = WaiterTab.CREATE_ORDER,
                        categories = menu.categories,
                        products = menu.products,
                        tables = updatedTables,
                        serverClockOffsetMs = offset,
                    )
                }
                scheduleCoalescedDashboardRefresh(delayMs = 250L)
            } catch (e: ApiException) {
                _uiState.update { it.copy(loadingMenu = false, errorBanner = e.message) }
            }
        }
    }

    fun loadTableMenu(tableNumber: Int, silent: Boolean = false) {
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        menuJob?.cancel()
        menuJob = viewModelScope.launch {
            if (!silent && _uiState.value.products.isEmpty()) {
                _uiState.update { it.copy(loadingMenu = true, errorBanner = null) }
            }
            try {
                val menu = api.fetchTableMenuAndOrders(baseUrl, token, tableNumber)
                lastMenuFetchMs = System.currentTimeMillis()
                _uiState.update { st ->
                    val offset = menu.serverNowMs?.let { it - System.currentTimeMillis() }
                        ?: st.serverClockOffsetMs
                    val updatedTables = st.tables.map { tbl ->
                        if (tbl.tableNumber == tableNumber) {
                            tbl.copy(
                                seatCount = menu.seatCount,
                                seats = menu.seats,
                                billGroups = menu.billGroups,
                                currentStatus = menu.currentStatus,
                                currentSession = menu.currentSession ?: tbl.currentSession,
                                activeOrders = menu.activeOrders,
                                orderCount = menu.activeOrders.size,
                            )
                        } else tbl
                    }
                    if (st.selectedTableNumber != tableNumber) {
                        return@update st.copy(
                            categories = menu.categories,
                            products = menu.products,
                            tables = updatedTables,
                            serverClockOffsetMs = offset,
                        )
                    }
                    val liveActiveFound = menu.activeOrders.isNotEmpty() || menu.currentSession != null || menu.billGroups.isNotEmpty()
                    val keepAddMenu = st.cart.isNotEmpty() || (st.showAddFoodMenu && !liveActiveFound)
                    val openBgIds = menu.billGroups.filter { it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING") }.map { it.id }
                    val resolvedBgId = st.selectedBillGroupId?.takeIf { it in openBgIds } ?: openBgIds.firstOrNull()
                    st.copy(
                        loadingMenu = false,
                        selectedTableStatus = menu.currentStatus,
                        selectedTableSeatCount = menu.seatCount,
                        selectedTableSeats = menu.seats,
                        selectedTableBillGroups = menu.billGroups,
                        selectedBillGroupId = resolvedBgId,
                        selectedTableSession = menu.currentSession,
                        showAddFoodMenu = keepAddMenu,
                        categories = menu.categories,
                        products = menu.products,
                        tables = updatedTables,
                        serverClockOffsetMs = offset,
                    )
                }
            } catch (e: ApiException) {
                _uiState.update { it.copy(loadingMenu = false, errorBanner = e.message) }
            }
        }
    }

    fun openAddFoodMenu(billGroupId: String? = null) {
        val tbl = _uiState.value.selectedTableNumber
        _uiState.update {
            it.copy(
                selectedBillGroupId = billGroupId ?: it.selectedBillGroupId,
                showAddFoodMenu = true,
                errorBanner = null,
            )
        }
        if (tbl != null && _uiState.value.products.isEmpty()) {
            loadTableMenu(tbl)
        }
    }

    fun selectBillGroupForOrder(billGroupId: String?) {
        _uiState.update { it.copy(selectedBillGroupId = billGroupId, errorBanner = null) }
    }

    fun toggleFirstBillSeat(seatId: String) {
        _uiState.update { st ->
            val cur = st.selectedFirstBillSeatIds
            val next = if (seatId in cur && cur.size > 1) cur - seatId else cur + seatId
            st.copy(selectedFirstBillSeatIds = next)
        }
    }

    fun openCreateBillGroupDialog(show: Boolean) {
        if (show) {
            pendingBillGroupRequestId = UUID.randomUUID().toString()
        }
        _uiState.update { it.copy(showCreateBillGroupDialog = show, billGroupError = null) }
    }

    fun createBillGroup(seatIds: List<String>, groupName: String, openMenuAfter: Boolean = false) {
        val stNow = _uiState.value
        val tbl = stNow.selectedTableNumber ?: return
        if (stNow.creatingBillGroup) return
        val token = prefs.getToken() ?: return
        val baseUrl = stNow.serverUrl
        val activeSessionId = stNow.selectedTableSession?.id
        val reqId = pendingBillGroupRequestId
        if (seatIds.isEmpty()) {
            _uiState.update { it.copy(billGroupError = "Select at least one available seat.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(creatingBillGroup = true, billGroupError = null, errorBanner = null) }
            try {
                val created = api.createBillGroup(
                    baseUrl = baseUrl,
                    token = token,
                    tableNumber = tbl,
                    seatIds = seatIds,
                    groupName = groupName,
                    sessionId = activeSessionId,
                    clientRequestId = reqId,
                )
                pendingBillGroupRequestId = UUID.randomUUID().toString()
                _uiState.update { st ->
                    val mergedGroups = (st.selectedTableBillGroups.filterNot { it.id == created.id || it.billGroupId == created.billGroupId } + created)
                    st.copy(
                        creatingBillGroup = false,
                        showCreateBillGroupDialog = false,
                        billGroupError = null,
                        selectedTableBillGroups = mergedGroups,
                        selectedBillGroupId = created.id,
                        showAddFoodMenu = openMenuAfter,
                        tables = st.tables.map { tblItem ->
                            if (tblItem.tableNumber == tbl) tblItem.copy(billGroups = mergedGroups) else tblItem
                        },
                        successBanner = "Created ${created.groupName} (${created.seatLabels.joinToString(", ")}) on Table 0$tbl",
                    )
                }
                loadTableMenu(tbl, silent = true)
                scheduleCoalescedDashboardRefresh(delayMs = 200L)
            } catch (e: ApiException) {
                _uiState.update { it.copy(creatingBillGroup = false, billGroupError = e.message) }
            }
        }
    }

    fun openMoveSeatDialog(seat: SeatInfo?) {
        _uiState.update { it.copy(moveSeatSource = seat, billGroupError = null) }
    }

    fun confirmMoveSeat(toBillGroupId: String) {
        val st = _uiState.value
        val tbl = st.selectedTableNumber ?: return
        val seat = st.moveSeatSource ?: return
        if (st.movingSeat) return
        val token = prefs.getToken() ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(movingSeat = true, billGroupError = null) }
            try {
                api.moveSeatBetweenBillGroups(
                    baseUrl = st.serverUrl,
                    token = token,
                    tableNumber = tbl,
                    seatId = seat.seatId,
                    fromBillGroupId = seat.billGroupId,
                    toBillGroupId = toBillGroupId,
                )
                _uiState.update {
                    it.copy(
                        movingSeat = false,
                        moveSeatSource = null,
                        successBanner = "Moved ${seat.label} safely.",
                    )
                }
                loadTableMenu(tbl, silent = true)
                scheduleCoalescedDashboardRefresh(delayMs = 200L)
            } catch (e: ApiException) {
                _uiState.update { it.copy(movingSeat = false, billGroupError = e.message) }
            }
        }
    }

    fun closeAddFoodMenu() {
        _uiState.update { it.copy(showAddFoodMenu = false, errorBanner = null) }
    }

    fun openReleasePendingDialog(show: Boolean) {
        _uiState.update { it.copy(showReleaseDialog = show, releaseError = null) }
    }

    fun submitReleaseWithPendingPayment(tableNumber: Int, releasePassword: String, reason: String) {
        if (_uiState.value.releasingTable) return
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl
        if (releasePassword.isBlank()) {
            _uiState.update { it.copy(releaseError = "Please enter the Admin Table Release Password.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(releasingTable = true, releaseError = null, errorBanner = null) }
            try {
                val res = api.releaseTableWithPendingPayment(
                    baseUrl = baseUrl,
                    token = token,
                    tableNumber = tableNumber,
                    releasePassword = releasePassword,
                    reason = reason,
                )
                val msg = res.optString("message", "Table 0$tableNumber released with pending payment.")
                _uiState.update { st ->
                    st.copy(
                        releasingTable = false,
                        showReleaseDialog = false,
                        releaseError = null,
                        selectedTableNumber = null,
                        selectedTableSession = null,
                        selectedTableStatus = "AVAILABLE",
                        cart = emptyMap(),
                        activeTab = WaiterTab.TABLES,
                        successBanner = msg,
                    )
                }
                refreshDashboard(silent = true)
            } catch (e: ApiException) {
                _uiState.update { it.copy(releasingTable = false, releaseError = e.message) }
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
        val tblCard = st.tables.find { it.tableNumber == tableNum }
        val liveGroups = (tblCard?.billGroups?.ifEmpty { null } ?: st.selectedTableBillGroups)
            .filter { it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING") }

        val targetBgId = st.selectedBillGroupId?.takeIf { id -> liveGroups.any { it.id == id } }
        if (liveGroups.size > 1 && targetBgId == null) {
            _uiState.update { it.copy(errorBanner = "Please select which customer Bill Group to order for.") }
            return
        }
        val effectiveSeatIds = if (liveGroups.isEmpty()) st.selectedFirstBillSeatIds.toList() else emptyList()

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
                    billGroupId = targetBgId,
                    seatIds = effectiveSeatIds,
                    createBillGroup = liveGroups.isEmpty(),
                )
                pendingClientRequestId = UUID.randomUUID().toString()
                _uiState.update { cur ->
                    val updatedList = listOf(created) + cur.myOrders.filterNot { it.id == created.id }
                    val updatedTables = cur.tables.map { tbl ->
                        if (tbl.tableNumber == tableNum) {
                            val nextOrders = listOf(created) + tbl.activeOrders.filterNot { it.id == created.id }
                            tbl.copy(
                                currentStatus = if (tbl.currentStatus == "AVAILABLE") "OCCUPIED" else tbl.currentStatus,
                                activeOrders = nextOrders,
                                orderCount = nextOrders.size,
                            )
                        } else tbl
                    }
                    cur.copy(
                        submittingOrder = false,
                        cart = emptyMap(),
                        customerName = "",
                        customerMobile = "",
                        customerNote = "",
                        myOrders = updatedList,
                        tables = updatedTables,
                        showAddFoodMenu = false,
                        activeTab = WaiterTab.CREATE_ORDER,
                        successBanner = "Order ${created.orderCode} added to Table 0$tableNum session • Sent for Admin confirmation.",
                    )
                }
                scheduleCoalescedTableRefresh(tableNum, delayMs = 150L)
                scheduleCoalescedDashboardRefresh(delayMs = 200L)
            } catch (e: ApiException) {
                _uiState.update { it.copy(submittingOrder = false, errorBanner = e.message) }
            }
        }
    }

    private fun patchOrderAcrossState(
        st: WaiterUiState,
        orderId: String,
        transform: (WaiterOrder) -> WaiterOrder,
    ): WaiterUiState {
        fun mergeSplitMeta(existing: WaiterOrder, next: WaiterOrder): WaiterOrder {
            if (next.sessionBillGroupCount > 0 || existing.sessionBillGroupCount == 0) return next
            return next.copy(
                billGroup = next.billGroup ?: existing.billGroup,
                billGroupId = next.billGroupId.ifBlank { existing.billGroupId },
                billGroupName = next.billGroupName.ifBlank { existing.billGroupName },
                billGroupCode = next.billGroupCode.ifBlank { existing.billGroupCode },
                sessionBillGroupCount = existing.sessionBillGroupCount,
                isSplitBill = existing.isSplitBill,
                seatIds = next.seatIds.ifEmpty { existing.seatIds },
            )
        }
        return st.copy(
            myOrders = st.myOrders.map { if (it.id == orderId) mergeSplitMeta(it, transform(it)) else it },
            tables = st.tables.map { tbl ->
                if (tbl.activeOrders.any { it.id == orderId }) {
                    tbl.copy(
                        activeOrders = tbl.activeOrders.map { if (it.id == orderId) mergeSplitMeta(it, transform(it)) else it },
                        billGroups = tbl.billGroups.map { bg ->
                            if (bg.orders.any { it.id == orderId }) {
                                bg.copy(orders = bg.orders.map { if (it.id == orderId) mergeSplitMeta(it, transform(it)) else it })
                            } else bg
                        },
                    )
                } else tbl
            },
            selectedTableBillGroups = st.selectedTableBillGroups.map { bg ->
                if (bg.orders.any { it.id == orderId }) {
                    bg.copy(orders = bg.orders.map { if (it.id == orderId) mergeSplitMeta(it, transform(it)) else it })
                } else bg
            },
        )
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
                    patchOrderAcrossState(cur, updated.id) { updated }.copy(
                        inFlightServeKeys = cur.inFlightServeKeys - key,
                        successBanner = "$itemName marked Served.",
                    )
                }
                scheduleCoalescedDashboardRefresh(delayMs = 220L)
            } catch (e: ApiException) {
                _uiState.update { it.copy(inFlightServeKeys = it.inFlightServeKeys - key, errorBanner = e.message) }
            }
        }
    }

    fun requestCancelOrder(order: WaiterOrder?) {
        _uiState.update { it.copy(cancelTargetOrder = order) }
    }

    fun cancelOrder(orderId: String, orderCode: String, reason: String = "Cancelled by waiter") {
        if (orderId in _uiState.value.inFlightCancelIds) return
        val token = prefs.getToken() ?: return
        val baseUrl = _uiState.value.serverUrl

        viewModelScope.launch {
            _uiState.update { it.copy(inFlightCancelIds = it.inFlightCancelIds + orderId, errorBanner = null) }
            try {
                val updated = api.cancelOrder(baseUrl, token, orderId, reason)
                _uiState.update { cur ->
                    patchOrderAcrossState(cur, updated.id) { updated }.copy(
                        inFlightCancelIds = cur.inFlightCancelIds - orderId,
                        cancelTargetOrder = null,
                        successBanner = "Order $orderCode cancelled cleanly.",
                    )
                }
                scheduleCoalescedDashboardRefresh(delayMs = 220L)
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
        val signalStartNs = if (BuildConfig.DEBUG) System.nanoTime() else 0L
        val serverNowIso = payload?.optString("serverNow", "")?.takeIf { it.isNotBlank() }
            ?: payload?.optString("emittedAt", "")
        val parsedServerNowMs = ServerTimeUtils.parseIsoMs(serverNowIso)
        if (parsedServerNowMs != null) {
            _uiState.update { it.copy(serverClockOffsetMs = parsedServerNowMs - System.currentTimeMillis()) }
        }

        val orderCode = payload?.optString("orderCode", "")?.takeIf { it.isNotBlank() }
        val orderId = payload?.optString("orderId", "")?.takeIf { it.isNotBlank() }
        val tblNum = if (payload != null && !payload.isNull("tableNumber")) payload.optInt("tableNumber") else null

        // Optimistically patch in-memory order/item state across myOrders + tables + billGroups (<2ms)
        when (eventName) {
            "waiter:order:confirmed" -> {
                if (orderId != null) {
                    _uiState.update { st ->
                        patchOrderAcrossState(st, orderId) { ord ->
                            ord.copy(
                                orderStatus = "ACCEPTED",
                                acceptedAt = payload?.optString("acceptedAt", "").orEmpty().ifBlank { ord.acceptedAt },
                                kitchenSentAt = payload?.optString("kitchenSentAt", "").orEmpty().ifBlank { ord.kitchenSentAt },
                                items = ord.items.map { it.copy(itemStatus = if (it.itemStatus == "PENDING") "CONFIRMED" else it.itemStatus) },
                            )
                        }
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
                        patchOrderAcrossState(st, orderId) { ord ->
                            ord.copy(
                                orderStatus = "REJECTED",
                                rejectedReason = reason,
                                items = ord.items.map { it.copy(itemStatus = "CANCELLED") },
                            )
                        }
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
                        patchOrderAcrossState(st, orderId) { ord ->
                            ord.copy(
                                items = ord.items.map { it ->
                                    if (it.itemId == readyItemId) {
                                        it.copy(
                                            itemStatus = "READY",
                                            kitchenReadyAt = itemObj?.optString("kitchenReadyAt", "").orEmpty().ifBlank { it.kitchenReadyAt },
                                        )
                                    } else it
                                }
                            )
                        }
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
                        patchOrderAcrossState(st, orderId) { ord ->
                            ord.copy(orderStatus = nextStatus)
                        }
                    }
                }
            }
            "waiter:billgroup:paid" -> {
                val gName = payload?.optString("groupName", "Bill group") ?: "Bill group"
                playAlert(urgent = false)
                val tblPrefix = if (tblNum != null) "Table 0$tblNum • " else ""
                val msg = "$tblPrefix$gName marked PAID"
                pushLocalAlert("Bill Settled", msg, "CONFIRMED", tblNum, null)
                _uiState.value.selectedTableNumber?.let { curTbl ->
                    if (tblNum == null || curTbl == tblNum) {
                        scheduleCoalescedTableRefresh(curTbl, delayMs = 250L)
                    }
                }
            }
            "table:billgroup:updated", "table:session:updated", "table:monitoring:updated", "table:updated" -> {
                _uiState.value.selectedTableNumber?.let { curTbl ->
                    if (tblNum == null || curTbl == tblNum) {
                        scheduleCoalescedTableRefresh(curTbl, delayMs = 280L)
                    }
                }
            }
            "waiter:table:closed" -> {
                if (tblNum != null) {
                    _uiState.update { st ->
                        st.copy(
                            tables = st.tables.map { tbl ->
                                if (tbl.tableNumber == tblNum) {
                                    tbl.copy(
                                        currentStatus = "AVAILABLE",
                                        occupancyStatus = "AVAILABLE",
                                        engagementStatus = "AVAILABLE",
                                        assignedWaiterId = null,
                                        assignedWaiterName = null,
                                        isAssignedToMe = false,
                                        sessionStartedAt = null,
                                        engagedAt = null,
                                        primaryOrderCode = "",
                                        primaryGroupLabel = "",
                                        currentSession = null,
                                        billGroups = emptyList(),
                                        activeOrders = emptyList(),
                                        orderCount = 0,
                                    )
                                } else tbl
                            },
                            selectedTableSession = if (st.selectedTableNumber == tblNum) null else st.selectedTableSession,
                            selectedTableStatus = if (st.selectedTableNumber == tblNum) "AVAILABLE" else st.selectedTableStatus,
                            selectedTableBillGroups = if (st.selectedTableNumber == tblNum) emptyList() else st.selectedTableBillGroups,
                        )
                    }
                }
                _uiState.value.selectedTableNumber?.let { curTbl ->
                    if (tblNum == null || curTbl == tblNum) {
                        scheduleCoalescedTableRefresh(curTbl, delayMs = 280L)
                    }
                }
            }
            "notification:created" -> {
                playAlert(urgent = true)
            }
        }
        if (BuildConfig.DEBUG) {
            Log.d("WaiterPerf", "UI socket $eventName applied in ${"%.2f".format((System.nanoTime() - signalStartNs) / 1e6)}ms")
        }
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
            if (alertInFlight.compareAndSet(false, true)) {
                try {
                    val tg = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 90)
                    tg.startTone(
                        if (urgent) ToneGenerator.TONE_PROP_BEEP2 else ToneGenerator.TONE_PROP_ACK,
                        300,
                    )
                    delay(340L)
                    tg.release()
                } catch (_: Exception) {
                } finally {
                    alertInFlight.set(false)
                }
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
