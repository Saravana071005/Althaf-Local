package com.althaffoodcourt.waiter.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.filled.AddShoppingCart
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.TableRestaurant
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.flow.StateFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.althaffoodcourt.waiter.BuildConfig
import com.althaffoodcourt.waiter.R
import com.althaffoodcourt.waiter.data.BillGroupSummary
import com.althaffoodcourt.waiter.data.MenuProduct
import com.althaffoodcourt.waiter.data.SeatInfo
import com.althaffoodcourt.waiter.data.ServerHealthInfo
import com.althaffoodcourt.waiter.data.ServerTimeUtils
import com.althaffoodcourt.waiter.data.SocketConnState
import com.althaffoodcourt.waiter.data.SplitBillSeatFormatter
import com.althaffoodcourt.waiter.data.TableCardInfo
import com.althaffoodcourt.waiter.data.TableSessionSummary
import com.althaffoodcourt.waiter.data.WaiterOrder
import com.althaffoodcourt.waiter.data.WaiterOrderItem
import com.althaffoodcourt.waiter.ui.theme.AlthafColors

@Composable
fun WaiterRootScreen(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    if (state.restoringSession) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(AlthafColors.NavyPrimary),
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Image(
                    painter = painterResource(id = R.drawable.althaf_logo),
                    contentDescription = "Althaf Food Court",
                    modifier = Modifier
                        .size(104.dp)
                        .clip(CircleShape),
                )
                Spacer(modifier = Modifier.height(16.dp))
                Text(
                    text = "ALTHAF FOOD COURT",
                    color = Color.White,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                )
                Spacer(modifier = Modifier.height(10.dp))
                CircularProgressIndicator(color = AlthafColors.Silver, strokeWidth = 3.dp)
            }
        }
    } else if (state.user == null) {
        WaiterLoginScreen(state = state, vm = vm)
    } else {
        WaiterMainShell(state = state, vm = vm)
    }
}

@Composable
fun WaiterLoginScreen(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    var waiterId by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(AlthafColors.Background)
            .verticalScroll(rememberScrollState())
            .imePadding(),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(AlthafColors.NavyPrimary)
                .padding(horizontal = 20.dp, vertical = 28.dp),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                ) {
                    Surface(
                        color = AlthafColors.NavySecondary,
                        shape = RoundedCornerShape(20.dp),
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.2f)),
                        modifier = Modifier.clickable { vm.testServerHealth() },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                imageVector = if (state.healthInfo?.ok == true) Icons.Default.Wifi else Icons.Default.WifiOff,
                                contentDescription = "Render Server Status",
                                tint = AlthafColors.Silver,
                                modifier = Modifier.size(16.dp),
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = when {
                                    state.checkingHealth -> "Checking Render..."
                                    state.healthInfo?.ok == true -> "Render Online"
                                    else -> "Render Offline • Retry"
                                },
                                color = Color.White,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                Spacer(modifier = Modifier.height(8.dp))
                Image(
                    painter = painterResource(id = R.drawable.althaf_logo),
                    contentDescription = "Althaf Logo",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(92.dp)
                        .clip(CircleShape),
                )
                Spacer(modifier = Modifier.height(12.dp))
                Text(
                    text = "ALTHAF FOOD COURT",
                    color = Color.White,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 1.sp,
                )
                Text(
                    text = "Waiter Service Portal",
                    color = AlthafColors.Silver,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        Column(modifier = Modifier.padding(20.dp)) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, AlthafColors.Border),
            ) {
                Column(modifier = Modifier.padding(20.dp)) {
                    Text(
                        text = "Waiter Sign In",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = AlthafColors.TextPrimary,
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Enter your Waiter ID and Password assigned by Admin.",
                        fontSize = 13.sp,
                        color = AlthafColors.TextSecondary,
                    )
                    Spacer(modifier = Modifier.height(16.dp))

                    OutlinedTextField(
                        value = waiterId,
                        onValueChange = { waiterId = it },
                        label = { Text("Waiter ID") },
                        placeholder = { Text("e.g. W01") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Characters,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(modifier = Modifier.height(12.dp))

                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password") },
                        singleLine = true,
                        visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            IconButton(onClick = { passwordVisible = !passwordVisible }) {
                                Icon(
                                    imageVector = if (passwordVisible) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                    contentDescription = "Toggle Password",
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        keyboardActions = KeyboardActions(onDone = { vm.login(waiterId, password) }),
                        modifier = Modifier.fillMaxWidth(),
                    )

                    if (!state.loginError.isNullOrBlank()) {
                        Spacer(modifier = Modifier.height(12.dp))
                        Surface(
                            color = AlthafColors.CrimsonBg,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, AlthafColors.Crimson.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = state.loginError,
                                color = AlthafColors.Crimson,
                                fontSize = 13.sp,
                                modifier = Modifier.padding(12.dp),
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(18.dp))
                    Button(
                        onClick = { vm.login(waiterId, password) },
                        enabled = !state.loggingIn,
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp),
                    ) {
                        if (state.loggingIn) {
                            CircularProgressIndicator(color = Color.White, modifier = Modifier.size(20.dp), strokeWidth = 2.5.dp)
                            Spacer(modifier = Modifier.width(10.dp))
                            Text("Signing In...")
                        } else {
                            Text("Sign In", fontSize = 15.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(14.dp))
            state.healthInfo?.let { info ->
                Surface(
                    color = if (info.ok) AlthafColors.EmeraldBg else AlthafColors.AmberBg,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(
                        1.dp,
                        if (info.ok) AlthafColors.Emerald.copy(alpha = 0.3f) else AlthafColors.Amber.copy(alpha = 0.35f),
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { vm.testServerHealth() },
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = if (info.ok) Icons.Default.Wifi else Icons.Default.WifiOff,
                            contentDescription = null,
                            tint = if (info.ok) AlthafColors.Emerald else AlthafColors.Amber,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = if (info.ok) {
                                "Connected to Centralized Render Backend (${info.latencyMs}ms)"
                            } else {
                                "${info.message} • Tap to retry"
                            },
                            color = if (info.ok) AlthafColors.Emerald else AlthafColors.Amber,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun WaiterMainShell(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    val allAlertsCount = state.localAlerts.size + state.alerts.size
    val readyCount = state.myOrders.sumOf { ord -> ord.items.count { it.itemStatus == "READY" } }

    Scaffold(
        containerColor = AlthafColors.Background,
        topBar = {
            Surface(color = AlthafColors.NavyPrimary) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Image(
                            painter = painterResource(id = R.drawable.althaf_logo),
                            contentDescription = "Althaf Logo",
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape),
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column {
                            Text(
                                text = "ALTHAF WAITER",
                                color = Color.White,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.ExtraBold,
                            )
                            Text(
                                text = "${state.user?.name ?: ""} (${state.user?.adminId ?: ""})",
                                color = AlthafColors.Silver,
                                fontSize = 12.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        ConnectionBadge(state.socketState)
                        IconButton(onClick = { vm.toggleSound() }) {
                            Icon(
                                imageVector = if (state.soundEnabled) Icons.Default.NotificationsActive else Icons.Default.NotificationsOff,
                                contentDescription = "Sound",
                                tint = Color.White,
                            )
                        }
                        IconButton(onClick = { vm.refreshDashboard(silent = false) }) {
                            Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = Color.White)
                        }
                        IconButton(onClick = { vm.logout() }) {
                            Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "Logout", tint = Color.White)
                        }
                    }
                }
            }
        },
        bottomBar = {
            NavigationBar(containerColor = Color.White) {
                NavigationBarItem(
                    selected = state.activeTab == WaiterTab.TABLES,
                    onClick = { vm.selectTab(WaiterTab.TABLES) },
                    icon = { Icon(Icons.Default.TableRestaurant, contentDescription = null) },
                    label = { Text("Tables", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = state.activeTab == WaiterTab.CREATE_ORDER,
                    onClick = { vm.selectTab(WaiterTab.CREATE_ORDER) },
                    icon = {
                        BadgedBox(
                            badge = {
                                val cartCount = state.cart.values.sumOf { it.quantity }
                                if (cartCount > 0) Badge { Text("$cartCount") }
                            },
                        ) {
                            Icon(Icons.Default.AddShoppingCart, contentDescription = null)
                        }
                    },
                    label = { Text("Order", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = state.activeTab == WaiterTab.MY_ORDERS,
                    onClick = { vm.selectTab(WaiterTab.MY_ORDERS) },
                    icon = {
                        BadgedBox(
                            badge = {
                                if (readyCount > 0) {
                                    Badge(containerColor = AlthafColors.Emerald) { Text("$readyCount") }
                                }
                            },
                        ) {
                            Icon(Icons.AutoMirrored.Filled.ReceiptLong, contentDescription = null)
                        }
                    },
                    label = { Text("Orders", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = state.activeTab == WaiterTab.ALERTS,
                    onClick = { vm.selectTab(WaiterTab.ALERTS) },
                    icon = {
                        BadgedBox(
                            badge = {
                                if (allAlertsCount > 0) Badge(containerColor = AlthafColors.Crimson) { Text("$allAlertsCount") }
                            },
                        ) {
                            Icon(Icons.Default.Notifications, contentDescription = null)
                        }
                    },
                    label = { Text("Alerts", fontSize = 11.sp) },
                )
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            if (!state.errorBanner.isNullOrBlank()) {
                Surface(color = AlthafColors.CrimsonBg, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = state.errorBanner,
                            color = AlthafColors.Crimson,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.weight(1f),
                        )
                        IconButton(onClick = { vm.dismissBanners() }, modifier = Modifier.size(22.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Close", tint = AlthafColors.Crimson, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            if (!state.successBanner.isNullOrBlank()) {
                Surface(color = AlthafColors.EmeraldBg, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = AlthafColors.Emerald, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = state.successBanner,
                            color = AlthafColors.Emerald,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                        )
                        IconButton(onClick = { vm.dismissBanners() }, modifier = Modifier.size(22.dp)) {
                            Icon(Icons.Default.Close, contentDescription = "Close", tint = AlthafColors.Emerald, modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            when (state.activeTab) {
                WaiterTab.TABLES -> WaiterTablesScreen(state = state, vm = vm)
                WaiterTab.CREATE_ORDER -> WaiterMenuOrderScreen(state = state, vm = vm)
                WaiterTab.MY_ORDERS -> WaiterOrdersScreen(state = state, vm = vm)
                WaiterTab.ALERTS -> WaiterAlertsScreen(state = state, vm = vm)
            }
        }
    }

    if (state.showReleaseDialog && state.selectedTableNumber != null) {
        val tblCard = state.tables.find { it.tableNumber == state.selectedTableNumber }
        val pendingAmt = state.selectedTableSession?.pendingAmount
            ?: tblCard?.currentSession?.pendingAmount
            ?: (tblCard?.activeOrders ?: emptyList()).sumOf { it.totalAmount }
        ReleaseTablePendingDialog(
            tableNumber = state.selectedTableNumber,
            pendingAmount = pendingAmt,
            releasing = state.releasingTable,
            errorText = state.releaseError,
            onDismiss = { vm.openReleasePendingDialog(false) },
            onConfirm = { password, reason ->
                vm.submitReleaseWithPendingPayment(state.selectedTableNumber, password, reason)
            },
        )
    }

    state.cancelTargetOrder?.let { targetOrd ->
        CancelOrderReasonDialog(
            order = targetOrd,
            inFlight = targetOrd.id in state.inFlightCancelIds,
            onDismiss = { vm.requestCancelOrder(null) },
            onConfirm = { reason ->
                vm.cancelOrder(targetOrd.id, targetOrd.orderCode, reason)
            },
        )
    }

    if (state.showCreateBillGroupDialog && state.selectedTableNumber != null) {
        val tblCard = state.tables.find { it.tableNumber == state.selectedTableNumber }
        val seats = tblCard?.seats?.ifEmpty { null } ?: state.selectedTableSeats
        val seatCount = tblCard?.seatCount ?: state.selectedTableSeatCount
        CreateBillGroupDialog(
            tableNumber = state.selectedTableNumber,
            seatCount = seatCount,
            seats = seats,
            creating = state.creatingBillGroup,
            errorText = state.billGroupError,
            onDismiss = { vm.openCreateBillGroupDialog(false) },
            onCreate = { pickedSeats, name, openMenuAfter ->
                vm.createBillGroup(pickedSeats, name, openMenuAfter)
            },
        )
    }

    state.moveSeatSource?.let { srcSeat ->
        val tblCard = state.tables.find { it.tableNumber == state.selectedTableNumber }
        val groups = (tblCard?.billGroups?.ifEmpty { null } ?: state.selectedTableBillGroups)
            .filter { it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING") && it.id != srcSeat.billGroup }
        MoveSeatConfirmDialog(
            seat = srcSeat,
            targetGroups = groups,
            moving = state.movingSeat,
            errorText = state.billGroupError,
            onDismiss = { vm.openMoveSeatDialog(null) },
            onConfirm = { targetId -> vm.confirmMoveSeat(targetId) },
        )
    }
}

@Composable
private fun ConnectionBadge(state: SocketConnState) {
    val (color, label) = when (state) {
        SocketConnState.CONNECTED -> AlthafColors.Emerald to "LIVE"
        SocketConnState.CONNECTING -> AlthafColors.Amber to "SYNC"
        SocketConnState.DISCONNECTED, SocketConnState.ERROR -> AlthafColors.Crimson to "POLL"
    }
    Surface(
        color = color.copy(alpha = 0.2f),
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, color),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(color),
            )
            Spacer(modifier = Modifier.width(5.dp))
            Text(text = label, color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
fun WaiterTablesScreen(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    val activeCount = state.myOrders.count {
        it.orderStatus !in listOf("SERVED", "COMPLETED", "REJECTED", "CANCELLED")
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 14.dp, vertical = 12.dp),
    ) {
        // Minimal Compact Statistics Bar (Active Orders + Completed Today)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, AlthafColors.Border),
                modifier = Modifier.weight(1f),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        "Active Orders",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = AlthafColors.TextSecondary,
                    )
                    Text(
                        "$activeCount",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AlthafColors.NavyPrimary,
                    )
                }
            }
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, AlthafColors.Border),
                modifier = Modifier.weight(1f),
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        "Completed Today",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        color = AlthafColors.TextSecondary,
                    )
                    Text(
                        "${state.completedOrdersCount}",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AlthafColors.Emerald,
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(14.dp))
        Text(
            text = "Dining Tables",
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
            color = AlthafColors.TextPrimary,
        )
        Spacer(modifier = Modifier.height(8.dp))

        if (state.loadingDashboard && state.tables.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = AlthafColors.NavyPrimary)
            }
        } else {
            val diningTables = state.tables
                .filter { it.isActive }
                .sortedBy { it.tableNumber }
            if (diningTables.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text(
                        text = "No active dining tables configured.\nAsk Admin to add tables.",
                        color = AlthafColors.TextSecondary,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
            } else {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(2),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(diningTables, key = { it.tableNumber }) { tbl ->
                        TableGridCard(
                            table = tbl,
                            tickerFlow = vm.tickerFlow,
                            serverClockOffsetMs = state.serverClockOffsetMs,
                            onSelect = { vm.selectAndOpenTable(tbl.tableNumber) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun IsolatedTableTimerText(
    startedAtIso: String?,
    tickerFlow: StateFlow<Long>,
    serverClockOffsetMs: Long,
) {
    val tickMs by tickerFlow.collectAsState()
    val elapsedMs = ServerTimeUtils.elapsedBetween(
        startedAtIso,
        null,
        tickMs + serverClockOffsetMs,
    )
    Text(
        text = "Timer: ${ServerTimeUtils.formatDurationMs(elapsedMs)}",
        fontSize = 12.sp,
        fontWeight = FontWeight.SemiBold,
        color = AlthafColors.NavyPrimary,
    )
}

@Composable
private fun TableGridCard(
    table: TableCardInfo,
    tickerFlow: StateFlow<Long>,
    serverClockOffsetMs: Long,
    onSelect: () -> Unit,
) {
    val ownedByOther = !table.isAssignedToMe && !table.assignedWaiterId.isNullOrBlank()
    val isOccupied = table.currentStatus != "AVAILABLE" ||
        table.currentSession != null ||
        table.activeOrders.isNotEmpty()
    val hasReadyItems = isOccupied && table.activeOrders.any { o -> o.items.any { it.itemStatus == "READY" } }
    val isPayPending = isOccupied && (table.currentStatus == "PAYMENT_PENDING" || table.currentSession?.status == "PAYMENT_PENDING")

    val sessionStartedIso = if (isOccupied) {
        table.currentSession?.startedAt
            ?: table.currentSession?.openedAt
            ?: table.sessionStartedAt
            ?: table.engagedAt
            ?: table.activeOrders.minByOrNull { it.createdAt ?: "" }?.createdAt
    } else null

    val latestOrderCode = if (isOccupied) {
        table.activeOrders.firstOrNull()?.orderCode
            ?: table.primaryOrderCode.takeIf { it.isNotBlank() }
    } else null

    val groupLabel = if (isOccupied) {
        table.billGroups.firstOrNull { it.status in listOf("ACTIVE", "PAYMENT_PENDING") }?.groupName
            ?: table.primaryGroupLabel.takeIf { it.isNotBlank() }
            ?: table.activeOrders.firstOrNull()?.let { ord ->
                ord.billGroupName.ifBlank { ord.customerName.orEmpty() }
            }?.takeIf { it.isNotBlank() }
    } else null

    val borderColor = when {
        hasReadyItems -> AlthafColors.Emerald
        isOccupied -> AlthafColors.NavyPrimary
        else -> AlthafColors.Border
    }

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = !ownedByOther, onClick = onSelect),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(
            containerColor = when {
                ownedByOther -> Color(0xFFF1F5F9)
                isOccupied -> Color.White
                else -> Color(0xFFFAFCFB)
            },
        ),
        border = BorderStroke(if (isOccupied || hasReadyItems) 1.5.dp else 1.dp, borderColor),
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = table.tableName.takeIf { it.isNotBlank() } ?: "Table ${table.tableNumber}",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = if (ownedByOther) AlthafColors.TextSecondary else AlthafColors.TextPrimary,
                )
                if (ownedByOther) {
                    Icon(
                        Icons.Default.Lock,
                        contentDescription = "Locked",
                        tint = AlthafColors.TextSecondary,
                        modifier = Modifier.size(15.dp),
                    )
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            val statusLabel = when {
                !isOccupied -> "AVAILABLE"
                hasReadyItems -> "ITEM READY"
                isPayPending -> "PAYMENT PENDING"
                else -> "OCCUPIED"
            }
            val badgeBg = when {
                !isOccupied -> AlthafColors.EmeraldBg
                hasReadyItems -> AlthafColors.EmeraldBg
                isPayPending -> AlthafColors.AmberBg
                else -> Color(0xFFE0ECFF)
            }
            val badgeFg = when {
                !isOccupied -> AlthafColors.Emerald
                hasReadyItems -> AlthafColors.Emerald
                isPayPending -> AlthafColors.Amber
                else -> AlthafColors.NavyPrimary
            }

            Surface(color = badgeBg, shape = RoundedCornerShape(6.dp)) {
                Text(
                    text = statusLabel,
                    color = badgeFg,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Spacer(modifier = Modifier.height(8.dp))

            if (isOccupied) {
                if (sessionStartedIso != null) {
                    IsolatedTableTimerText(
                        startedAtIso = sessionStartedIso,
                        tickerFlow = tickerFlow,
                        serverClockOffsetMs = serverClockOffsetMs,
                    )
                }
                if (!latestOrderCode.isNullOrBlank()) {
                    val extraCount = (table.orderCount - 1).coerceAtLeast(0)
                    Text(
                        text = if (extraCount > 0) "Order ID: $latestOrderCode (+$extraCount)" else "Order ID: $latestOrderCode",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AlthafColors.TextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (!groupLabel.isNullOrBlank()) {
                    Text(
                        text = "Customer/Group: $groupLabel",
                        fontSize = 11.sp,
                        color = AlthafColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            } else {
                Text(
                    text = "No active order.",
                    fontSize = 12.sp,
                    color = AlthafColors.TextSecondary,
                )
            }
        }
    }
}

@Composable
fun WaiterMenuOrderScreen(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    if (state.selectedTableNumber == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                Icon(Icons.Default.TableRestaurant, contentDescription = null, tint = AlthafColors.TextSecondary, modifier = Modifier.size(48.dp))
                Spacer(modifier = Modifier.height(8.dp))
                Text("No Table Selected", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Spacer(modifier = Modifier.height(4.dp))
                Text("Select any available dining table on the Tables tab first.", fontSize = 13.sp, color = AlthafColors.TextSecondary)
                Spacer(modifier = Modifier.height(14.dp))
                Button(
                    onClick = { vm.selectTab(WaiterTab.TABLES) },
                    colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
                ) {
                    Text("Choose Table")
                }
            }
        }
        return
    }

    val tblNum = state.selectedTableNumber ?: return
    var showOptionalCustomer by remember { mutableStateOf(false) }

    val tableCard = state.tables.find { it.tableNumber == tblNum }
    val liveSession = tableCard?.currentSession ?: state.selectedTableSession
    val liveBillGroups = (tableCard?.billGroups?.ifEmpty { null } ?: state.selectedTableBillGroups)
    val openBillGroups = liveBillGroups.filter {
        it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING")
    }
    val liveSeats = (tableCard?.seats?.ifEmpty { null } ?: state.selectedTableSeats)
    val seatCount = tableCard?.seatCount ?: state.selectedTableSeatCount

    val sessionOrders = remember(tableCard, state.myOrders, tblNum, liveSession) {
        val fromCard = tableCard?.activeOrders.orEmpty()
        val fromMine = state.myOrders.filter { o ->
            o.tableNumber == tblNum &&
                o.orderStatus !in listOf("CANCELLED", "REJECTED") &&
                (liveSession == null || o.tableSession == null || o.tableSession == liveSession.id)
        }
        if (fromCard.isNotEmpty()) fromCard else fromMine
    }
    val hasActiveSessionView = sessionOrders.isNotEmpty() || liveSession != null || liveBillGroups.isNotEmpty()

    val filteredProducts = remember(state.products, state.selectedCategoryId, state.menuSearch) {
        val q = state.menuSearch.trim().lowercase()
        state.products.filter { p ->
            val catOk = state.selectedCategoryId == null || p.categoryId == state.selectedCategoryId
            val searchOk = q.isBlank() || p.name.lowercase().contains(q) || p.categoryName.lowercase().contains(q)
            catOk && searchOk
        }
    }

    val cartItemsCount = state.cart.values.sumOf { it.quantity }
    val cartSubtotal = state.cart.values.sumOf { it.product.effectivePrice * it.quantity }

    if (!state.showAddFoodMenu && hasActiveSessionView) {
        ActiveTableSessionView(
            tableNumber = tblNum,
            tableStatus = tableCard?.currentStatus ?: state.selectedTableStatus,
            seatCount = seatCount,
            seats = liveSeats,
            billGroups = liveBillGroups,
            session = liveSession,
            orders = sessionOrders,
            state = state,
            vm = vm,
        )
        return
    }

    val selectedBg = openBillGroups.find { it.id == state.selectedBillGroupId }
        ?: if (openBillGroups.size == 1) openBillGroups.firstOrNull() else null

    Column(modifier = Modifier.fillMaxSize()) {
        // Table Selector Header
        Surface(color = Color.White, border = BorderStroke(1.dp, AlthafColors.Border)) {
            Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            if (selectedBg != null) {
                                "Ordering For: ${selectedBg.groupName} (${selectedBg.seatLabels.joinToString(", ")})"
                            } else if (hasActiveSessionView) {
                                "Select Customer Bill Group Below"
                            } else {
                                "New Customer Order • Select Seat(s)"
                            },
                            fontSize = 11.sp,
                            color = if (selectedBg != null) AlthafColors.Emerald else AlthafColors.Crimson,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "TABLE 0$tblNum${if (liveSession != null) " • ${liveSession.sessionCode}" else ""}",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = AlthafColors.NavyPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (hasActiveSessionView) {
                            OutlinedButton(onClick = { vm.closeAddFoodMenu() }) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Bills", fontSize = 12.sp)
                            }
                        }
                        OutlinedButton(onClick = { vm.selectTab(WaiterTab.TABLES) }) {
                            Text("Tables", fontSize = 12.sp)
                        }
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (openBillGroups.isNotEmpty()) {
                        openBillGroups.forEach { bg ->
                            val isSelected = selectedBg?.id == bg.id
                            FilterChip(
                                selected = isSelected,
                                onClick = { vm.selectBillGroupForOrder(bg.id) },
                                label = {
                                    Text(
                                        "${bg.groupName} (${bg.seatIds.joinToString("+")})",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                    )
                                },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = AlthafColors.NavyPrimary,
                                    selectedLabelColor = Color.White,
                                ),
                            )
                        }
                        OutlinedButton(
                            onClick = { vm.openCreateBillGroupDialog(true) },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(14.dp))
                            Spacer(modifier = Modifier.width(3.dp))
                            Text("New Bill", fontSize = 11.sp)
                        }
                    } else {
                        for (i in 1..seatCount) {
                            val sId = "S$i"
                            val checked = sId in state.selectedFirstBillSeatIds
                            FilterChip(
                                selected = checked,
                                onClick = { vm.toggleFirstBillSeat(sId) },
                                label = { Text("Seat $i", fontSize = 11.sp, fontWeight = FontWeight.SemiBold) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = AlthafColors.NavyPrimary,
                                    selectedLabelColor = Color.White,
                                ),
                            )
                        }
                        OutlinedButton(
                            onClick = { vm.openCreateBillGroupDialog(true) },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Text("Split Bills", fontSize = 11.sp)
                        }
                    }
                }
            }
        }

        // Optional Customer Notes Accordion
        Surface(
            color = Color(0xFFF8FAFC),
            modifier = Modifier
                .fillMaxWidth()
                .clickable { showOptionalCustomer = !showOptionalCustomer },
        ) {
            Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Optional Guest Note / Name",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AlthafColors.TextSecondary,
                    )
                    Icon(
                        imageVector = if (showOptionalCustomer) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                        contentDescription = null,
                        tint = AlthafColors.TextSecondary,
                    )
                }
                AnimatedVisibility(visible = showOptionalCustomer) {
                    Column(
                        modifier = Modifier.padding(top = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        OutlinedTextField(
                            value = state.customerName,
                            onValueChange = { vm.updateCustomerFields(name = it) },
                            label = { Text("Guest Name (Optional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = state.customerMobile,
                            onValueChange = { vm.updateCustomerFields(mobile = it) },
                            label = { Text("Mobile (Optional)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = state.customerNote,
                            onValueChange = { vm.updateCustomerFields(note = it) },
                            label = { Text("Kitchen Note / Spice Level (Optional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }

        OutlinedTextField(
            value = state.menuSearch,
            onValueChange = { vm.updateMenuSearch(it) },
            placeholder = { Text("Search food item...") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            trailingIcon = {
                if (state.menuSearch.isNotEmpty()) {
                    IconButton(onClick = { vm.updateMenuSearch("") }) {
                        Icon(Icons.Default.Close, contentDescription = "Clear")
                    }
                }
            },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 8.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedContainerColor = Color.White,
                unfocusedContainerColor = Color.White,
            ),
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 14.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FilterChip(
                selected = state.selectedCategoryId == null,
                onClick = { vm.selectCategory(null) },
                label = { Text("All") },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = AlthafColors.NavyPrimary,
                    selectedLabelColor = Color.White,
                ),
            )
            state.categories.forEach { cat ->
                FilterChip(
                    selected = state.selectedCategoryId == cat.id,
                    onClick = { vm.selectCategory(cat.id) },
                    label = { Text(cat.name) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = AlthafColors.NavyPrimary,
                        selectedLabelColor = Color.White,
                    ),
                )
            }
        }

        if (state.loadingMenu && state.products.isEmpty()) {
            Box(modifier = Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = AlthafColors.NavyPrimary)
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(filteredProducts, key = { it.id }) { prod ->
                    val qty = state.cart[prod.id]?.quantity ?: 0
                    MenuProductCard(
                        product = prod,
                        quantity = qty,
                        onAdd = { vm.addProductToCart(prod) },
                        onRemove = { vm.decrementProductFromCart(prod.id) },
                    )
                }
            }
        }

        // Bottom Cart Submit Bar (NO payment method/Cash/UPI collection here)
        if (cartItemsCount > 0) {
            Surface(
                color = AlthafColors.NavyPrimary,
                shadowElevation = 8.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "$cartItemsCount item(s) • Table 0$tblNum${if (selectedBg != null) " (${selectedBg.groupName})" else ""}",
                            color = Color.White,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            text = "Est. Value: ₹${cartSubtotal.toInt()} • Sent for Admin Confirmation",
                            color = AlthafColors.Silver,
                            fontSize = 11.sp,
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = { vm.clearCart() }) {
                            Icon(Icons.Default.Close, contentDescription = "Clear Cart", tint = AlthafColors.Silver)
                        }
                        Button(
                            onClick = { vm.submitOrder() },
                            enabled = !state.submittingOrder,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.Emerald),
                        ) {
                            if (state.submittingOrder) {
                                CircularProgressIndicator(color = Color.White, modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            } else {
                                Text("Submit Order", fontWeight = FontWeight.ExtraBold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MenuProductCard(
    product: MenuProduct,
    quantity: Int,
    onAdd: () -> Unit,
    onRemove: () -> Unit,
) {
    val st = product.availabilityStatus.uppercase()
    val unavailable = st == "OUT_OF_STOCK" || st == "UNAVAILABLE"

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = if (unavailable) Color(0xFFF8FAFC) else Color.White),
        border = BorderStroke(1.dp, if (quantity > 0) AlthafColors.NavyPrimary else AlthafColors.Border),
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = product.name,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (unavailable) AlthafColors.TextSecondary else AlthafColors.TextPrimary,
                )
                Spacer(modifier = Modifier.height(3.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "₹${product.effectivePrice.toInt()}",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AlthafColors.NavyPrimary,
                    )
                    Text(text = product.categoryName, fontSize = 11.sp, color = AlthafColors.TextSecondary)
                    if (st != "AVAILABLE") {
                        Surface(
                            color = if (unavailable) AlthafColors.CrimsonBg else AlthafColors.AmberBg,
                            shape = RoundedCornerShape(5.dp),
                        ) {
                            Text(
                                text = st.replace('_', ' '),
                                color = if (unavailable) AlthafColors.Crimson else AlthafColors.Amber,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                    }
                }
            }

            if (unavailable) {
                Text("OUT", color = AlthafColors.Crimson, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            } else if (quantity == 0) {
                OutlinedButton(
                    onClick = onAdd,
                    shape = RoundedCornerShape(8.dp),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                ) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Add", fontWeight = FontWeight.Bold)
                }
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onRemove, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Default.Remove, contentDescription = "Decrease", tint = AlthafColors.NavyPrimary)
                    }
                    Text(
                        text = "$quantity",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AlthafColors.NavyPrimary,
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )
                    IconButton(onClick = onAdd, modifier = Modifier.size(34.dp)) {
                        Icon(Icons.Default.Add, contentDescription = "Increase", tint = AlthafColors.NavyPrimary)
                    }
                }
            }
        }
    }
}

@Composable
fun WaiterOrdersScreen(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    if (state.myOrders.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                Icon(Icons.AutoMirrored.Filled.ReceiptLong, contentDescription = null, tint = AlthafColors.TextSecondary, modifier = Modifier.size(48.dp))
                Spacer(modifier = Modifier.height(8.dp))
                Text("No Waiter Orders Yet", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Spacer(modifier = Modifier.height(4.dp))
                Text("Select a table and submit an order to track Admin confirmation and Chef readiness live.", fontSize = 13.sp, color = AlthafColors.TextSecondary)
            }
        }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(state.myOrders, key = { it.id }) { order ->
            WaiterOrderCard(
                order = order,
                tables = state.tables,
                tickerFlow = vm.tickerFlow,
                serverClockOffsetMs = state.serverClockOffsetMs,
                delayThresholdMin = state.servingDelayThresholdMinutes,
                inFlightServeKeys = state.inFlightServeKeys,
                inFlightCancel = order.id in state.inFlightCancelIds,
                onMarkServed = { itemId, itemName -> vm.markItemServed(order.id, itemId, itemName) },
                onCancel = { vm.requestCancelOrder(order) },
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WaiterOrderCard(
    order: WaiterOrder,
    tables: List<TableCardInfo> = emptyList(),
    tickerFlow: StateFlow<Long>,
    serverClockOffsetMs: Long,
    delayThresholdMin: Int,
    inFlightServeKeys: Set<String>,
    inFlightCancel: Boolean,
    onMarkServed: (String, String) -> Unit,
    onCancel: () -> Unit,
) {
    val statusMeta = when (order.orderStatus) {
        "NEW", "PENDING" -> Triple("Waiting Admin Confirmation", AlthafColors.Sky, AlthafColors.SkyBg)
        "ACCEPTED" -> Triple("Confirmed • Sent to Kitchen", AlthafColors.Indigo, AlthafColors.IndigoBg)
        "PREPARING" -> Triple("Kitchen In Progress", AlthafColors.Amber, AlthafColors.AmberBg)
        "READY" -> Triple("Ready to Serve", AlthafColors.Emerald, AlthafColors.EmeraldBg)
        "REJECTED" -> Triple("Rejected by Admin", AlthafColors.Crimson, AlthafColors.CrimsonBg)
        "CANCELLED" -> Triple("Cancelled", AlthafColors.TextSecondary, Color(0xFFF1F5F9))
        else -> Triple("Served", AlthafColors.NavyPrimary, Color(0xFFEEF2F7))
    }

    val submittedIso = order.submittedAt ?: order.createdAt
    val totalEndIso = order.servedAt ?: order.rejectedAt
    val tableCode = SplitBillSeatFormatter.formatTableCode(order.tableNumber)
    val splitSeatText = remember(order, tables) {
        SplitBillSeatFormatter.resolveSplitSeatBadge(order, tables)
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(
            if (order.orderStatus == "READY") 2.dp else 1.dp,
            if (order.orderStatus == "READY") AlthafColors.Emerald else AlthafColors.Border,
        ),
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                FlowRow(
                    modifier = Modifier
                        .weight(1f)
                        .padding(end = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Text(
                        text = order.orderCode,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AlthafColors.NavyPrimary,
                        maxLines = 1,
                        modifier = Modifier.align(Alignment.CenterVertically),
                    )
                    if (tableCode.isNotBlank()) {
                        Text(
                            text = "|",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AlthafColors.TextSecondary,
                            modifier = Modifier.align(Alignment.CenterVertically),
                        )
                        Surface(
                            color = AlthafColors.NavyPrimary,
                            shape = RoundedCornerShape(6.dp),
                            modifier = Modifier.align(Alignment.CenterVertically),
                        ) {
                            Text(
                                text = tableCode,
                                color = Color.White,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                            )
                        }
                    }
                    if (!splitSeatText.isNullOrBlank()) {
                        Text(
                            text = "|",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AlthafColors.TextSecondary,
                            modifier = Modifier.align(Alignment.CenterVertically),
                        )
                        Surface(
                            color = AlthafColors.SkyBg,
                            shape = RoundedCornerShape(6.dp),
                            border = BorderStroke(0.8.dp, AlthafColors.Sky.copy(alpha = 0.35f)),
                            modifier = Modifier.align(Alignment.CenterVertically),
                        ) {
                            Text(
                                text = splitSeatText,
                                color = AlthafColors.Sky,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                            )
                        }
                    }
                }
                Surface(color = statusMeta.third, shape = RoundedCornerShape(8.dp)) {
                    Text(
                        text = statusMeta.first,
                        color = statusMeta.second,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }

            if (order.orderStatus == "REJECTED" && order.rejectedReason.isNotBlank()) {
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "Reason: ${order.rejectedReason}",
                    color = AlthafColors.Crimson,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                )
            }

            // Server-Synced Timers A / B / Total (isolated recomposition via tickerFlow)
            Spacer(modifier = Modifier.height(8.dp))
            WaiterOrderTimerStrip(
                submittedIso = submittedIso,
                totalEndIso = totalEndIso,
                acceptedAt = order.acceptedAt,
                rejectedAt = order.rejectedAt,
                readyAt = order.readyAt,
                isLive = order.orderStatus !in listOf("SERVED", "PAID", "COMPLETED", "CANCELLED", "REJECTED"),
                tickerFlow = tickerFlow,
                serverClockOffsetMs = serverClockOffsetMs,
            )

            HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp), color = AlthafColors.Border)

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                order.items.forEach { item ->
                    val lockKey = "${order.id}::${item.itemId}"

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "${item.quantity}x ${item.productName}",
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AlthafColors.TextPrimary,
                            )
                            IsolatedWaiterItemStatusText(
                                item = item,
                                delayThresholdMin = delayThresholdMin,
                                tickerFlow = tickerFlow,
                                serverClockOffsetMs = serverClockOffsetMs,
                            )
                        }

                        if (item.itemStatus == "READY") {
                            Button(
                                onClick = { onMarkServed(item.itemId, item.productName) },
                                enabled = lockKey !in inFlightServeKeys,
                                shape = RoundedCornerShape(8.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            ) {
                                if (lockKey in inFlightServeKeys) {
                                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                                } else {
                                    Text("Mark Served", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        } else if (item.itemStatus == "SERVED") {
                            Surface(color = AlthafColors.EmeraldBg, shape = RoundedCornerShape(6.dp)) {
                                Text(
                                    text = "SERVED",
                                    color = AlthafColors.Emerald,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }
                    }
                }
            }

            if (order.orderStatus in listOf("NEW", "PENDING", "ACCEPTED")) {
                Spacer(modifier = Modifier.height(10.dp))
                OutlinedButton(
                    onClick = onCancel,
                    enabled = !inFlightCancel,
                    shape = RoundedCornerShape(8.dp),
                ) {
                    Text(
                        text = if (inFlightCancel) "Cancelling..." else "Cancel Order",
                        color = AlthafColors.Crimson,
                        fontSize = 12.sp,
                    )
                }
            }
        }
    }
}

@Composable
fun WaiterAlertsScreen(
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    val combined = state.localAlerts + state.alerts
    if (combined.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                Icon(Icons.Default.Notifications, contentDescription = null, tint = AlthafColors.TextSecondary, modifier = Modifier.size(48.dp))
                Spacer(modifier = Modifier.height(8.dp))
                Text("No Pending Alerts", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Spacer(modifier = Modifier.height(4.dp))
                Text("Real-time Kitchen Ready, Admin Confirmed/Rejected, and Delay alerts appear here.", fontSize = 13.sp, color = AlthafColors.TextSecondary)
            }
        }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(combined, key = { it.id }) { alert ->
            val accent = when (alert.type) {
                "READY" -> AlthafColors.Emerald
                "REJECTED" -> AlthafColors.Crimson
                else -> AlthafColors.NavyPrimary
            }
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = Color.White),
                border = BorderStroke(1.dp, accent.copy(alpha = 0.4f)),
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(alert.title, fontWeight = FontWeight.Bold, color = accent, fontSize = 14.sp)
                        Spacer(modifier = Modifier.height(3.dp))
                        Text(alert.message, fontSize = 13.sp, color = AlthafColors.TextPrimary)
                    }
                    TextButton(onClick = { vm.acknowledgeAlert(alert) }) {
                        Text("Ack")
                    }
                }
            }
        }
    }
}

@Composable
private fun IsolatedWaiterItemStatusText(
    item: WaiterOrderItem,
    delayThresholdMin: Int,
    tickerFlow: StateFlow<Long>,
    serverClockOffsetMs: Long,
) {
    val itemNowMs = if (item.itemStatus == "READY") {
        val tickMs by tickerFlow.collectAsState()
        tickMs + serverClockOffsetMs
    } else {
        System.currentTimeMillis() + serverClockOffsetMs
    }
    val itemReadyWaitMs = if (item.itemStatus == "READY" && item.kitchenReadyAt != null) {
        ServerTimeUtils.elapsedBetween(item.kitchenReadyAt, item.servedAt, itemNowMs)
    } else null
    val overdue = item.itemStatus == "READY" &&
        (itemReadyWaitMs ?: 0L) >= delayThresholdMin * 60_000L

    Text(
        text = when (item.itemStatus) {
            "CONFIRMED" -> "Confirmed • Kitchen Queued"
            "PREPARING" -> "Preparing in Kitchen"
            "READY" -> "Ready Wait: ${ServerTimeUtils.formatDurationMs(itemReadyWaitMs)}${if (overdue) " (OVER 8M)" else ""}"
            "SERVED" -> "Served at ${ServerTimeUtils.formatClock(item.servedAt)}"
            "CANCELLED" -> "Cancelled"
            else -> "Pending Admin Review"
        },
        fontSize = 11.sp,
        color = when {
            overdue -> AlthafColors.Crimson
            item.itemStatus == "READY" -> AlthafColors.Emerald
            item.itemStatus == "PREPARING" -> AlthafColors.Amber
            item.itemStatus == "CONFIRMED" -> AlthafColors.Indigo
            else -> AlthafColors.TextSecondary
        },
        fontWeight = if (item.itemStatus == "READY") FontWeight.Bold else FontWeight.Normal,
    )
}

@Composable
private fun WaiterOrderTimerStrip(
    submittedIso: String?,
    totalEndIso: String?,
    acceptedAt: String?,
    rejectedAt: String?,
    readyAt: String?,
    isLive: Boolean,
    tickerFlow: StateFlow<Long>,
    serverClockOffsetMs: Long,
) {
    val effectiveServerNowMs = if (isLive) {
        val tickMs by tickerFlow.collectAsState()
        tickMs + serverClockOffsetMs
    } else {
        System.currentTimeMillis() + serverClockOffsetMs
    }
    val timerTotalMs = ServerTimeUtils.elapsedBetween(submittedIso, totalEndIso, effectiveServerNowMs)
    val timerAdminReviewMs = ServerTimeUtils.elapsedBetween(
        submittedIso,
        acceptedAt ?: rejectedAt,
        effectiveServerNowMs,
    )
    val timerKitchenMs = if (acceptedAt != null) {
        ServerTimeUtils.elapsedBetween(acceptedAt, readyAt, effectiveServerNowMs)
    } else null

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFFF8FAFC), RoundedCornerShape(8.dp))
            .padding(horizontal = 10.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = "Review: ${ServerTimeUtils.formatDurationMs(timerAdminReviewMs)}",
            fontSize = 11.sp,
            color = AlthafColors.TextSecondary,
        )
        Text(
            text = "Kitchen: ${ServerTimeUtils.formatDurationMs(timerKitchenMs)}",
            fontSize = 11.sp,
            color = AlthafColors.TextSecondary,
        )
        Text(
            text = "Total: ${ServerTimeUtils.formatDurationMs(timerTotalMs)}",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = AlthafColors.NavyPrimary,
        )
    }
}

@Composable
private fun IsolatedSessionDurationText(
    sessionCode: String,
    seatCount: Int,
    startedAtIso: String?,
    tickerFlow: StateFlow<Long>,
    serverClockOffsetMs: Long,
) {
    val tickMs by tickerFlow.collectAsState()
    val openedElapsedMs = ServerTimeUtils.elapsedBetween(
        startedAtIso,
        null,
        tickMs + serverClockOffsetMs,
    )
    Text(
        text = "$sessionCode • $seatCount Seats • Duration ${ServerTimeUtils.formatDurationMs(openedElapsedMs)}",
        fontSize = 12.sp,
        color = AlthafColors.TextSecondary,
    )
}

@Composable
private fun ActiveTableSessionView(
    tableNumber: Int,
    tableStatus: String,
    seatCount: Int,
    seats: List<SeatInfo>,
    billGroups: List<BillGroupSummary>,
    session: TableSessionSummary?,
    orders: List<WaiterOrder>,
    state: WaiterUiState,
    vm: WaiterViewModel,
) {
    val activeOrders = orders.filter { it.orderStatus !in listOf("CANCELLED", "REJECTED") }
    val sessionBillTotal = session?.totalAmount?.takeIf { it > 0.0 }
        ?: activeOrders.sumOf { it.totalAmount }
    val sessionStartedIso = session?.openedAt ?: activeOrders.minByOrNull { it.createdAt ?: "" }?.createdAt

    val displaySeats = seats.ifEmpty {
        (1..seatCount).map { i ->
            SeatInfo("S$i", i, "Seat $i", "AVAILABLE", null, null, "", "")
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Surface(color = Color.White, border = BorderStroke(1.dp, AlthafColors.Border)) {
            Column(modifier = Modifier.padding(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = "TABLE 0$tableNumber",
                                fontSize = 19.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = AlthafColors.NavyPrimary,
                            )
                            val isPayPending = tableStatus == "PAYMENT_PENDING" || session?.status == "PAYMENT_PENDING"
                            Surface(
                                color = if (isPayPending) AlthafColors.AmberBg else AlthafColors.SkyBg,
                                shape = RoundedCornerShape(6.dp),
                            ) {
                                Text(
                                    text = if (isPayPending) "PAYMENT PENDING" else "OCCUPIED",
                                    color = if (isPayPending) AlthafColors.Amber else AlthafColors.Sky,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(3.dp))
                        IsolatedSessionDurationText(
                            sessionCode = session?.sessionCode ?: "Active Session",
                            seatCount = seatCount,
                            startedAtIso = sessionStartedIso,
                            tickerFlow = vm.tickerFlow,
                            serverClockOffsetMs = state.serverClockOffsetMs,
                        )
                    }
                    OutlinedButton(onClick = { vm.selectTab(WaiterTab.TABLES) }) {
                        Text("Tables", fontSize = 12.sp)
                    }
                }

                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    displaySeats.forEach { s ->
                        val occupied = s.status == "OCCUPIED"
                        Surface(
                            color = if (occupied) AlthafColors.SkyBg else AlthafColors.EmeraldBg,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, if (occupied) AlthafColors.Sky else AlthafColors.Emerald),
                            modifier = Modifier.clickable {
                                if (occupied && billGroups.count { it.paymentStatus != "PAID" && it.status in listOf("ACTIVE", "PAYMENT_PENDING") } >= 2) {
                                    vm.openMoveSeatDialog(s)
                                } else if (!occupied) {
                                    vm.openCreateBillGroupDialog(true)
                                }
                            },
                        ) {
                            Column(modifier = Modifier.padding(horizontal = 9.dp, vertical = 5.dp)) {
                                Text(s.label, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = AlthafColors.TextPrimary)
                                Text(
                                    text = if (occupied) s.groupName.ifBlank { "Assigned" } else "Free",
                                    fontSize = 9.sp,
                                    color = if (occupied) AlthafColors.Sky else AlthafColors.Emerald,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))
                Surface(
                    color = AlthafColors.NavyPrimary,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column {
                            Text("Table Session Total (${billGroups.size.coerceAtLeast(1)} Bill Group${if (billGroups.size == 1) "" else "s"})", fontSize = 11.sp, color = AlthafColors.Silver)
                            Text(
                                text = "${activeOrders.size} order(s) • ₹${sessionBillTotal.toInt()}",
                                fontSize = 18.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = Color.White,
                            )
                        }
                        if (session != null && session.pendingAmount > 0.0) {
                            Surface(color = AlthafColors.Amber, shape = RoundedCornerShape(6.dp)) {
                                Text(
                                    text = "Due: ₹${session.pendingAmount.toInt()}",
                                    color = Color.White,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }
                    }
                }

                Spacer(modifier = Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(
                        onClick = { vm.openCreateBillGroupDialog(true) },
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("New Bill Group", fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1)
                    }
                    OutlinedButton(
                        onClick = { vm.openReleasePendingDialog(true) },
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, AlthafColors.Crimson),
                        modifier = Modifier.weight(1f),
                    ) {
                        Icon(Icons.Default.Lock, contentDescription = null, tint = AlthafColors.Crimson, modifier = Modifier.size(15.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            "Release Table",
                            color = AlthafColors.Crimson,
                            fontWeight = FontWeight.Bold,
                            fontSize = 12.sp,
                            maxLines = 1,
                        )
                    }
                }
            }
        }

        if (billGroups.isNotEmpty()) {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(billGroups, key = { it.id }) { bg ->
                    val isPaid = bg.paymentStatus == "PAID" || bg.status == "PAID" || bg.status == "CLOSED"
                    val bgOrders = if (bg.orders.isNotEmpty()) bg.orders else activeOrders.filter { it.billGroup == bg.id || it.billGroupId == bg.billGroupId }
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.cardColors(containerColor = if (isPaid) Color(0xFFF8FAFC) else Color.White),
                        border = BorderStroke(2.dp, if (isPaid) AlthafColors.Emerald else AlthafColors.NavyPrimary),
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "${bg.groupName} • ₹${bg.totalAmount.toInt()}",
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = AlthafColors.NavyPrimary,
                                    )
                                    Text(
                                        text = bg.seatLabels.joinToString(", "),
                                        fontSize = 12.sp,
                                        color = AlthafColors.TextSecondary,
                                    )
                                }
                                Surface(
                                    color = if (isPaid) AlthafColors.EmeraldBg else AlthafColors.AmberBg,
                                    shape = RoundedCornerShape(6.dp),
                                ) {
                                    Text(
                                        text = if (isPaid) "PAID" else "PENDING",
                                        color = if (isPaid) AlthafColors.Emerald else AlthafColors.Amber,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                    )
                                }
                            }

                            if (!isPaid) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Button(
                                    onClick = { vm.openAddFoodMenu(bg.id) },
                                    shape = RoundedCornerShape(8.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.Emerald),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Add Food to ${bg.groupName}", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                }
                            }

                            if (bgOrders.isNotEmpty()) {
                                Spacer(modifier = Modifier.height(10.dp))
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    bgOrders.forEach { order ->
                                        WaiterOrderCard(
                                            order = order,
                                            tables = state.tables,
                                            tickerFlow = vm.tickerFlow,
                                            serverClockOffsetMs = state.serverClockOffsetMs,
                                            delayThresholdMin = state.servingDelayThresholdMinutes,
                                            inFlightServeKeys = state.inFlightServeKeys,
                                            inFlightCancel = order.id in state.inFlightCancelIds,
                                            onMarkServed = { itemId, itemName -> vm.markItemServed(order.id, itemId, itemName) },
                                            onCancel = { vm.requestCancelOrder(order) },
                                        )
                                    }
                                }
                            } else {
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("No orders placed for ${bg.groupName} yet.", fontSize = 12.sp, color = AlthafColors.TextSecondary)
                            }
                        }
                    }
                }
            }
        } else if (activeOrders.isEmpty()) {
            Box(modifier = Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Text("Session Opened — No Orders Yet", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    Spacer(modifier = Modifier.height(6.dp))
                    Button(
                        onClick = { vm.openAddFoodMenu(null) },
                        colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
                    ) {
                        Text("Add First Food Order")
                    }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(activeOrders, key = { it.id }) { order ->
                    WaiterOrderCard(
                        order = order,
                        tables = state.tables,
                        tickerFlow = vm.tickerFlow,
                        serverClockOffsetMs = state.serverClockOffsetMs,
                        delayThresholdMin = state.servingDelayThresholdMinutes,
                        inFlightServeKeys = state.inFlightServeKeys,
                        inFlightCancel = order.id in state.inFlightCancelIds,
                        onMarkServed = { itemId, itemName -> vm.markItemServed(order.id, itemId, itemName) },
                        onCancel = { vm.requestCancelOrder(order) },
                    )
                }
            }
        }
    }
}

@Composable
private fun CreateBillGroupDialog(
    tableNumber: Int,
    seatCount: Int,
    seats: List<SeatInfo>,
    creating: Boolean,
    errorText: String?,
    onDismiss: () -> Unit,
    onCreate: (List<String>, String, Boolean) -> Unit,
) {
    val seatList = seats.ifEmpty {
        (1..seatCount).map { i -> SeatInfo("S$i", i, "Seat $i", "AVAILABLE", null, null, "", "") }
    }
    var pickedSeats by remember { mutableStateOf(setOf<String>()) }
    var groupName by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!creating) onDismiss() },
        title = { Text("New Customer / Bill Group (Table 0$tableNumber)", fontWeight = FontWeight.Bold, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Select available seat(s) to share or keep separate on this bill:", fontSize = 12.sp, color = AlthafColors.TextSecondary)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    seatList.forEach { s ->
                        val occupied = s.status == "OCCUPIED"
                        val selected = s.seatId in pickedSeats
                        FilterChip(
                            selected = selected,
                            enabled = !occupied && !creating,
                            onClick = {
                                pickedSeats = if (selected) pickedSeats - s.seatId else pickedSeats + s.seatId
                            },
                            label = {
                                Text(if (occupied) "${s.label} (${s.groupName})" else s.label, fontSize = 11.sp)
                            },
                        )
                    }
                }
                OutlinedTextField(
                    value = groupName,
                    onValueChange = { groupName = it },
                    label = { Text("Group Label (Optional, auto: Bill A/B/C)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (!errorText.isNullOrBlank()) {
                    Text(errorText, color = AlthafColors.Crimson, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onCreate(pickedSeats.toList(), groupName, true) },
                enabled = !creating && pickedSeats.isNotEmpty(),
                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.Emerald),
            ) {
                Text(if (creating) "Creating..." else "Create & Order", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !creating) {
                Text("Cancel")
            }
        },
    )
}

@Composable
private fun MoveSeatConfirmDialog(
    seat: SeatInfo,
    targetGroups: List<BillGroupSummary>,
    moving: Boolean,
    errorText: String?,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    var pickedTargetId by remember { mutableStateOf(targetGroups.firstOrNull()?.id ?: "") }

    AlertDialog(
        onDismissRequest = { if (!moving) onDismiss() },
        title = { Text("Move ${seat.label} to Another Bill", fontWeight = FontWeight.Bold, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "Confirm moving ${seat.label} from ${seat.groupName}. Previously sent kitchen items retain their preparation history.",
                    fontSize = 12.sp,
                    color = AlthafColors.TextSecondary,
                )
                targetGroups.forEach { bg ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { pickedTargetId = bg.id }
                            .background(
                                if (pickedTargetId == bg.id) AlthafColors.SkyBg else Color(0xFFF8FAFC),
                                RoundedCornerShape(8.dp),
                            )
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("${bg.groupName} (${bg.seatLabels.joinToString(", ")})", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                        if (pickedTargetId == bg.id) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = AlthafColors.NavyPrimary, modifier = Modifier.size(18.dp))
                        }
                    }
                }
                if (!errorText.isNullOrBlank()) {
                    Text(errorText, color = AlthafColors.Crimson, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onConfirm(pickedTargetId) },
                enabled = !moving && pickedTargetId.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
            ) {
                Text(if (moving) "Moving..." else "Confirm Move", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !moving) {
                Text("Cancel")
            }
        },
    )
}

@Composable
private fun ReleaseTablePendingDialog(
    tableNumber: Int,
    pendingAmount: Double,
    releasing: Boolean,
    errorText: String?,
    onDismiss: () -> Unit,
    onConfirm: (String, String) -> Unit,
) {
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var reason by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!releasing) onDismiss() },
        icon = { Icon(Icons.Default.Warning, contentDescription = null, tint = AlthafColors.Crimson) },
        title = {
            Text("Release Table 0$tableNumber (Pending Payment)", fontWeight = FontWeight.Bold, fontSize = 17.sp)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Surface(color = AlthafColors.AmberBg, shape = RoundedCornerShape(8.dp)) {
                    Text(
                        text = if (pendingAmount > 0) {
                            "Unpaid bill of ₹${pendingAmount.toInt()} will stay preserved in Admin → Released Tables with Pending Payment. Table 0$tableNumber will reset cleanly to AVAILABLE for new guests."
                        } else {
                            "Table 0$tableNumber will be released cleanly to AVAILABLE. Any unpaid session record remains preserved in Admin."
                        },
                        fontSize = 12.sp,
                        color = AlthafColors.TextPrimary,
                        modifier = Modifier.padding(10.dp),
                    )
                }
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Admin Table Release Password") },
                    singleLine = true,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                imageVector = if (showPassword) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                contentDescription = if (showPassword) "Hide password" else "Show password",
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = reason,
                    onValueChange = { reason = it },
                    label = { Text("Note / Reason (Optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (!errorText.isNullOrBlank()) {
                    Text(text = errorText, color = AlthafColors.Crimson, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onConfirm(password, reason) },
                enabled = !releasing && password.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.Crimson),
            ) {
                if (releasing) {
                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                } else {
                    Text("Verify & Release", fontWeight = FontWeight.Bold)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !releasing) {
                Text("Cancel")
            }
        },
    )
}

@Composable
private fun CancelOrderReasonDialog(
    order: WaiterOrder,
    inFlight: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    var reason by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!inFlight) onDismiss() },
        title = { Text("Cancel Order ${order.orderCode}", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "Cancelled orders are preserved for audit history and excluded from active kitchen & paid totals.",
                    fontSize = 12.sp,
                    color = AlthafColors.TextSecondary,
                )
                OutlinedTextField(
                    value = reason,
                    onValueChange = { reason = it },
                    label = { Text("Cancellation Reason (Required)") },
                    placeholder = { Text("e.g., Customer changed mind") },
                    singleLine = false,
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            Button(
                onClick = { onConfirm(reason.trim()) },
                enabled = !inFlight && reason.trim().isNotEmpty(),
                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.Crimson),
            ) {
                Text(if (inFlight) "Cancelling..." else "Confirm Cancel", fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !inFlight) {
                Text("Back")
            }
        },
    )
}
