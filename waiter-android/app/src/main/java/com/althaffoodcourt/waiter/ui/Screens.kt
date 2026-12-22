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
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddShoppingCart
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.QrCodeScanner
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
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
import com.althaffoodcourt.waiter.data.MenuProduct
import com.althaffoodcourt.waiter.data.ServerHealthInfo
import com.althaffoodcourt.waiter.data.ServerTimeUtils
import com.althaffoodcourt.waiter.data.SocketConnState
import com.althaffoodcourt.waiter.data.TableCardInfo
import com.althaffoodcourt.waiter.data.WaiterOrder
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

    if (state.showServerDialog) {
        ServerConfigModal(
            currentUrl = state.serverUrl,
            health = state.healthInfo,
            checking = state.checkingHealth,
            onTest = { vm.testServerHealth(it) },
            onSave = { vm.updateServerUrl(it) },
            onDismiss = { vm.openServerDialog(false) },
        )
    }

    if (state.showQrScanner) {
        QrScannerDialog(
            scanningBusy = state.scanningQr,
            errorMessage = state.qrError,
            onQrDetected = { vm.handleQrScanned(it) },
            onDismiss = { vm.openQrScanner(false) },
        )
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
                        modifier = Modifier.clickable { vm.openServerDialog(true) },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                imageVector = Icons.Default.Settings,
                                contentDescription = "Server Settings",
                                tint = AlthafColors.Silver,
                                modifier = Modifier.size(16.dp),
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = state.serverUrl.removePrefix("http://").removePrefix("https://"),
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
                        .clickable { vm.openServerDialog(true) },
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
                                "LAN Server Ready (${info.latencyMs}ms) • Tap to change IP"
                            } else {
                                "${info.message} • Tap to configure LAN IP"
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
                        IconButton(onClick = { vm.openServerDialog(true) }) {
                            Icon(Icons.Default.Settings, contentDescription = "Server", tint = Color.White)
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
    val effectiveServerNowMs = state.localTickMs + state.serverClockOffsetMs

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(14.dp),
    ) {
        // Prominent Scan QR Button + Summary Pill
        Button(
            onClick = { vm.openQrScanner(true) },
            shape = RoundedCornerShape(14.dp),
            colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
            modifier = Modifier
                .fillMaxWidth()
                .height(54.dp),
        ) {
            Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(22.dp))
            Spacer(modifier = Modifier.width(10.dp))
            Text("Scan Table QR Code", fontSize = 16.sp, fontWeight = FontWeight.Bold)
        }

        Spacer(modifier = Modifier.height(10.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, AlthafColors.Border),
                modifier = Modifier.weight(1f),
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("My Active Orders", fontSize = 11.sp, color = AlthafColors.TextSecondary)
                    Text(
                        "${state.myOrders.count { it.orderStatus !in listOf("SERVED", "COMPLETED", "REJECTED", "CANCELLED") }}",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AlthafColors.NavyPrimary,
                    )
                }
            }
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(10.dp),
                border = BorderStroke(1.dp, AlthafColors.Border),
                modifier = Modifier.weight(1f),
            ) {
                Column(modifier = Modifier.padding(10.dp)) {
                    Text("Completed Today", fontSize = 11.sp, color = AlthafColors.TextSecondary)
                    Text(
                        "${state.completedOrdersCount}",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = AlthafColors.Emerald,
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = "Select a Dining Table (01 – 06)",
            fontSize = 14.sp,
            fontWeight = FontWeight.Bold,
            color = AlthafColors.TextPrimary,
        )
        Spacer(modifier = Modifier.height(8.dp))

        if (state.loadingDashboard && state.tables.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = AlthafColors.NavyPrimary)
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Fixed(2),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(state.tables, key = { it.tableNumber }) { tbl ->
                    TableGridCard(
                        table = tbl,
                        effectiveServerNowMs = effectiveServerNowMs,
                        onSelect = { vm.selectAndOpenTable(tbl.tableNumber) },
                    )
                }
            }
        }
    }
}

@Composable
private fun TableGridCard(
    table: TableCardInfo,
    effectiveServerNowMs: Long,
    onSelect: () -> Unit,
) {
    val ownedByOther = !table.isAssignedToMe && !table.assignedWaiterId.isNullOrBlank()
    val hasReadyItems = table.activeOrders.any { o -> o.items.any { it.itemStatus == "READY" } }
    val oldestActiveIso = table.activeOrders.minByOrNull { it.createdAt ?: "" }?.createdAt ?: table.engagedAt
    val elapsedMs = if (table.activeOrders.isNotEmpty() || table.isAssignedToMe) {
        ServerTimeUtils.elapsedBetween(oldestActiveIso, null, effectiveServerNowMs)
    } else null

    val borderColor = when {
        hasReadyItems -> AlthafColors.Emerald
        table.isAssignedToMe -> AlthafColors.NavyPrimary
        ownedByOther -> AlthafColors.Border
        else -> AlthafColors.Border
    }

    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = !ownedByOther, onClick = onSelect),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (ownedByOther) Color(0xFFF1F5F9) else Color.White,
        ),
        border = BorderStroke(if (table.isAssignedToMe || hasReadyItems) 2.dp else 1.dp, borderColor),
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "TABLE 0${table.tableNumber}",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = if (ownedByOther) AlthafColors.TextSecondary else AlthafColors.TextPrimary,
                )
                if (ownedByOther) {
                    Icon(Icons.Default.Lock, contentDescription = "Locked", tint = AlthafColors.TextSecondary, modifier = Modifier.size(16.dp))
                }
            }
            Spacer(modifier = Modifier.height(6.dp))

            val statusLabel = when {
                hasReadyItems -> "ITEM READY"
                table.isAssignedToMe && table.activeOrders.isNotEmpty() -> "${table.activeOrders.size} ACTIVE"
                table.isAssignedToMe -> "SELECTED (MINE)"
                ownedByOther -> table.assignedWaiterName ?: "OCCUPIED"
                else -> "AVAILABLE"
            }
            val badgeBg = when {
                hasReadyItems -> AlthafColors.EmeraldBg
                table.isAssignedToMe -> AlthafColors.SkyBg
                ownedByOther -> Color(0xFFE2E8F0)
                else -> AlthafColors.EmeraldBg
            }
            val badgeFg = when {
                hasReadyItems -> AlthafColors.Emerald
                table.isAssignedToMe -> AlthafColors.Sky
                ownedByOther -> AlthafColors.TextSecondary
                else -> AlthafColors.Emerald
            }

            Surface(color = badgeBg, shape = RoundedCornerShape(6.dp)) {
                Text(
                    text = statusLabel,
                    color = badgeFg,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = when {
                    elapsedMs != null -> "Timer: ${ServerTimeUtils.formatDurationMs(elapsedMs)}"
                    ownedByOther -> "Assigned: ${table.assignedWaiterId ?: ""}"
                    else -> "Tap to Take Order"
                },
                fontSize = 11.sp,
                color = AlthafColors.TextSecondary,
                fontWeight = FontWeight.Medium,
            )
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
                Text("Select an available table or scan its QR code first.", fontSize = 13.sp, color = AlthafColors.TextSecondary)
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

    var showOptionalCustomer by remember { mutableStateOf(false) }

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

    Column(modifier = Modifier.fillMaxSize()) {
        // Table Selector Header
        Surface(color = Color.White, border = BorderStroke(1.dp, AlthafColors.Border)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column {
                    Text("Creating Order For", fontSize = 11.sp, color = AlthafColors.TextSecondary)
                    Text("TABLE 0${state.selectedTableNumber}", fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = AlthafColors.NavyPrimary)
                }
                OutlinedButton(onClick = { vm.selectTab(WaiterTab.TABLES) }) {
                    Text("Switch Table", fontSize = 12.sp)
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
                            text = "$cartItemsCount item(s) • Table 0${state.selectedTableNumber}",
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
    val effectiveServerNowMs = state.localTickMs + state.serverClockOffsetMs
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
                effectiveServerNowMs = effectiveServerNowMs,
                delayThresholdMin = state.servingDelayThresholdMinutes,
                inFlightServeKeys = state.inFlightServeKeys,
                inFlightCancel = order.id in state.inFlightCancelIds,
                onMarkServed = { itemId, itemName -> vm.markItemServed(order.id, itemId, itemName) },
                onCancel = { vm.cancelOrder(order.id, order.orderCode) },
            )
        }
    }
}

@Composable
private fun WaiterOrderCard(
    order: WaiterOrder,
    effectiveServerNowMs: Long,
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
    val timerTotalMs = ServerTimeUtils.elapsedBetween(submittedIso, totalEndIso, effectiveServerNowMs)
    val timerAdminReviewMs = ServerTimeUtils.elapsedBetween(
        submittedIso,
        order.acceptedAt ?: order.rejectedAt,
        effectiveServerNowMs,
    )
    val timerKitchenMs = if (order.acceptedAt != null) {
        ServerTimeUtils.elapsedBetween(order.acceptedAt, order.readyAt, effectiveServerNowMs)
    } else null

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
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(order.orderCode, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = AlthafColors.NavyPrimary)
                    if (order.tableNumber != null) {
                        Spacer(modifier = Modifier.width(8.dp))
                        Surface(color = AlthafColors.NavyPrimary, shape = RoundedCornerShape(6.dp)) {
                            Text(
                                text = "T0${order.tableNumber}",
                                color = Color.White,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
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

            // Server-Synced Timers A / B / Total
            Spacer(modifier = Modifier.height(8.dp))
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

            HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp), color = AlthafColors.Border)

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                order.items.forEach { item ->
                    val lockKey = "${order.id}::${item.itemId}"
                    val itemReadyWaitMs = if (item.kitchenReadyAt != null) {
                        ServerTimeUtils.elapsedBetween(item.kitchenReadyAt, item.servedAt, effectiveServerNowMs)
                    } else null
                    val overdue = item.itemStatus == "READY" &&
                        (itemReadyWaitMs ?: 0L) >= delayThresholdMin * 60_000L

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
fun ServerConfigModal(
    currentUrl: String,
    health: ServerHealthInfo?,
    checking: Boolean,
    onTest: (String) -> Unit,
    onSave: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var draftUrl by remember(currentUrl) { mutableStateOf(currentUrl) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Centralized Backend Settings", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Connect this Waiter app to your centralized Render HTTPS Backend URL or local PC server.",
                    fontSize = 12.sp,
                    color = AlthafColors.TextSecondary,
                )
                OutlinedTextField(
                    value = draftUrl,
                    onValueChange = { draftUrl = it },
                    label = { Text("Backend Base URL (https://...)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { draftUrl = BuildConfig.DEFAULT_SERVER_URL },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Render Default", fontSize = 11.sp)
                    }
                    OutlinedButton(
                        onClick = { draftUrl = "http://10.0.2.2:5000" },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Emulator Test", fontSize = 11.sp)
                    }
                }
                OutlinedButton(
                    onClick = { onTest(draftUrl) },
                    enabled = !checking,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(if (checking) "Checking..." else "Test Connection (/api/health)")
                }
                health?.let { info ->
                    Text(
                        text = if (info.ok) "OK • DB Connected (${info.latencyMs}ms)" else "Failed: ${info.message}",
                        color = if (info.ok) AlthafColors.Emerald else AlthafColors.Crimson,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { onSave(draftUrl) },
                colors = ButtonDefaults.buttonColors(containerColor = AlthafColors.NavyPrimary),
            ) {
                Text("Save & Connect")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel")
            }
        },
    )
}
