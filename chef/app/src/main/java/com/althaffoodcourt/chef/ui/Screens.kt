package com.althaffoodcourt.chef.ui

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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.NotificationsOff
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.althaffoodcourt.chef.BuildConfig
import com.althaffoodcourt.chef.R
import com.althaffoodcourt.chef.data.KitchenItem
import com.althaffoodcourt.chef.data.ServerHealthInfo
import com.althaffoodcourt.chef.data.ServerTimeUtils
import com.althaffoodcourt.chef.data.SocketConnState
import com.althaffoodcourt.chef.network.KitchenOrderUiBundle
import com.althaffoodcourt.chef.ui.theme.AlthafColors

@Composable
fun ChefRootScreen(
    state: ChefUiState,
    vm: ChefViewModel,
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
        ChefLoginScreen(state = state, vm = vm)
    } else {
        ChefDashboardScreen(state = state, vm = vm)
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
}

@Composable
fun ChefLoginScreen(
    state: ChefUiState,
    vm: ChefViewModel,
) {
    var chefId by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(AlthafColors.Background)
            .verticalScroll(rememberScrollState())
            .imePadding(),
    ) {
        // Brand Navy Header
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
                    contentDescription = "Althaf Food Court Logo",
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
                    text = "Chef Kitchen Portal",
                    color = AlthafColors.Silver,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Medium,
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(20.dp),
            verticalArrangement = Arrangement.Top,
        ) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = AlthafColors.Surface),
                border = BorderStroke(1.dp, AlthafColors.Border),
            ) {
                Column(modifier = Modifier.padding(20.dp)) {
                    Text(
                        text = "Chef Sign In",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = AlthafColors.TextPrimary,
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Enter your Chef credentials assigned by Admin.",
                        fontSize = 13.sp,
                        color = AlthafColors.TextSecondary,
                    )
                    Spacer(modifier = Modifier.height(16.dp))

                    OutlinedTextField(
                        value = chefId,
                        onValueChange = { chefId = it },
                        label = { Text("Chef ID") },
                        placeholder = { Text("e.g. CHEF1") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Characters,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = AlthafColors.NavyPrimary,
                            unfocusedBorderColor = AlthafColors.Border,
                        ),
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
                        keyboardActions = KeyboardActions(onDone = { vm.login(chefId, password) }),
                        modifier = Modifier.fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = AlthafColors.NavyPrimary,
                            unfocusedBorderColor = AlthafColors.Border,
                        ),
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
                        onClick = { vm.login(chefId, password) },
                        enabled = !state.loggingIn,
                        shape = RoundedCornerShape(10.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AlthafColors.NavyPrimary,
                            contentColor = Color.White,
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp),
                    ) {
                        if (state.loggingIn) {
                            CircularProgressIndicator(
                                color = Color.White,
                                modifier = Modifier.size(20.dp),
                                strokeWidth = 2.5.dp,
                            )
                            Spacer(modifier = Modifier.width(10.dp))
                            Text("Signing In...")
                        } else {
                            Text("Sign In to Kitchen", fontSize = 15.sp, fontWeight = FontWeight.Bold)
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
                                "Connected to LAN Server (${info.latencyMs}ms) • Tap to configure"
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
fun ChefDashboardScreen(
    state: ChefUiState,
    vm: ChefViewModel,
) {
    val effectiveServerNowMs = state.localTickMs + state.serverClockOffsetMs
    val totalPendingDishes = state.orders.sumOf { b ->
        b.items.count { it.itemStatus == "PENDING" || it.itemStatus == "PREPARING" }
    }
    val allReadyOrders = state.orders.count { it.order.orderStatus == "READY" }

    val filteredOrders = remember(state.orders, state.selectedTab, state.searchQuery) {
        val q = state.searchQuery.trim().lowercase()
        state.orders.filter { bundle ->
            val tabOk = when (state.selectedTab) {
                KitchenFilterTab.ALL -> true
                KitchenFilterTab.NEW -> bundle.order.orderStatus == "ACCEPTED"
                KitchenFilterTab.PREPARING -> bundle.order.orderStatus == "PREPARING"
                KitchenFilterTab.READY -> bundle.order.orderStatus == "READY"
            }
            val searchOk = if (q.isBlank()) {
                true
            } else {
                bundle.order.orderCode.lowercase().contains(q) ||
                    bundle.order.assignedWaiterName.lowercase().contains(q) ||
                    bundle.order.assignedWaiterId.lowercase().contains(q) ||
                    bundle.items.any { it.productName.lowercase().contains(q) }
            }
            tabOk && searchOk
        }
    }

    Scaffold(
        containerColor = AlthafColors.Background,
        topBar = {
            Surface(color = AlthafColors.NavyPrimary) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f),
                        ) {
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
                                    text = "ALTHAF CHEF",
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
                                    contentDescription = "Sound Alert",
                                    tint = Color.White,
                                )
                            }
                            IconButton(onClick = { vm.refreshKitchenOrders(silent = false) }) {
                                Icon(
                                    imageVector = Icons.Default.Refresh,
                                    contentDescription = "Refresh Queue",
                                    tint = Color.White,
                                )
                            }
                            IconButton(onClick = { vm.openServerDialog(true) }) {
                                Icon(
                                    imageVector = Icons.Default.Settings,
                                    contentDescription = "LAN Server",
                                    tint = Color.White,
                                )
                            }
                            IconButton(onClick = { vm.logout() }) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.Logout,
                                    contentDescription = "Logout",
                                    tint = Color.White,
                                )
                            }
                        }
                    }
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            if (!state.queueError.isNullOrBlank()) {
                Surface(
                    color = AlthafColors.CrimsonBg,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = Icons.Default.WifiOff,
                            contentDescription = null,
                            tint = AlthafColors.Crimson,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = state.queueError,
                            color = AlthafColors.Crimson,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }

            if (!state.actionBanner.isNullOrBlank()) {
                Surface(
                    color = AlthafColors.EmeraldBg,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = Icons.Default.CheckCircle,
                            contentDescription = null,
                            tint = AlthafColors.Emerald,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = state.actionBanner,
                            color = AlthafColors.Emerald,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                        )
                        IconButton(
                            onClick = { vm.dismissBanner() },
                            modifier = Modifier.size(24.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "Dismiss",
                                tint = AlthafColors.Emerald,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }
            }

            // KPI Summary Strip
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                KitchenKpiCard("Orders in Kitchen", "${state.orders.size}", AlthafColors.NavyPrimary, Modifier.weight(1f))
                KitchenKpiCard("Dishes To Cook", "$totalPendingDishes", AlthafColors.Amber, Modifier.weight(1f))
                KitchenKpiCard("All Items Ready", "$allReadyOrders", AlthafColors.Emerald, Modifier.weight(1f))
            }

            // Search Bar & Filter Tabs
            OutlinedTextField(
                value = state.searchQuery,
                onValueChange = { vm.updateSearch(it) },
                placeholder = { Text("Search dish name, waiter, or #order") },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                trailingIcon = {
                    if (state.searchQuery.isNotEmpty()) {
                        IconButton(onClick = { vm.updateSearch("") }) {
                            Icon(Icons.Default.Close, contentDescription = "Clear")
                        }
                    }
                },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = Color.White,
                    unfocusedContainerColor = Color.White,
                    focusedBorderColor = AlthafColors.NavyPrimary,
                    unfocusedBorderColor = AlthafColors.Border,
                ),
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 14.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                KitchenFilterTab.entries.forEach { tab ->
                    FilterChip(
                        selected = state.selectedTab == tab,
                        onClick = { vm.selectTab(tab) },
                        label = { Text(tab.label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = AlthafColors.NavyPrimary,
                            selectedLabelColor = Color.White,
                        ),
                    )
                }
            }

            if (state.loadingOrders && state.orders.isEmpty()) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = AlthafColors.NavyPrimary)
                }
            } else if (filteredOrders.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(
                            imageVector = Icons.Default.Restaurant,
                            contentDescription = null,
                            tint = AlthafColors.TextSecondary,
                            modifier = Modifier.size(48.dp),
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = "No Confirmed Orders in Kitchen Queue",
                            fontWeight = FontWeight.Bold,
                            fontSize = 16.sp,
                            color = AlthafColors.TextPrimary,
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Only Admin-confirmed orders appear here automatically in real time.",
                            fontSize = 13.sp,
                            color = AlthafColors.TextSecondary,
                        )
                    }
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(filteredOrders, key = { it.order.id }) { bundle ->
                        KitchenOrderCard(
                            bundle = bundle,
                            effectiveServerNowMs = effectiveServerNowMs,
                            inFlightKeys = state.inFlightItemKeys,
                            onStartPrep = { itemId, itemName ->
                                vm.startItemPrep(bundle.order.id, itemId, itemName)
                            },
                            onMarkReady = { itemId, itemName ->
                                vm.markItemReady(bundle.order.id, itemId, itemName)
                            },
                        )
                    }
                }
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
private fun KitchenKpiCard(
    title: String,
    value: String,
    accent: Color,
    modifier: Modifier = Modifier,
) {
    Card(
        modifier = modifier,
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, AlthafColors.Border),
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
            Text(text = title, fontSize = 11.sp, color = AlthafColors.TextSecondary, maxLines = 1)
            Spacer(modifier = Modifier.height(2.dp))
            Text(text = value, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = accent)
        }
    }
}

@Composable
private fun KitchenOrderCard(
    bundle: KitchenOrderUiBundle,
    effectiveServerNowMs: Long,
    inFlightKeys: Set<String>,
    onStartPrep: (String, String) -> Unit,
    onMarkReady: (String, String) -> Unit,
) {
    val order = bundle.order
    // Kitchen start reference: Admin Confirmation timestamp (acceptedAt / kitchenSentAt), persisted on MongoDB Atlas
    val kitchenStartIso = order.acceptedAt ?: order.kitchenSentAt ?: order.chefReceivedAt ?: order.createdAt
    val allItemsDone = bundle.items.all { it.itemStatus == "READY" || it.itemStatus == "SERVED" }
    val kitchenElapsedMs = ServerTimeUtils.elapsedBetween(
        startIso = kitchenStartIso,
        endIso = if (allItemsDone) order.readyAt else null,
        effectiveServerNowMs = effectiveServerNowMs,
    )
    val intakeDelayMs = ServerTimeUtils.elapsedBetween(
        startIso = order.acceptedAt ?: order.kitchenSentAt,
        endIso = order.chefReceivedAt,
        effectiveServerNowMs = effectiveServerNowMs,
    )
    val isOver8Min = (kitchenElapsedMs ?: 0L) >= 8 * 60 * 1000L && !allItemsDone

    val waiterLabel = buildString {
        if (order.assignedWaiterName.isNotBlank()) {
            append(order.assignedWaiterName)
            if (order.assignedWaiterId.isNotBlank()) {
                append(" (${order.assignedWaiterId})")
            }
        } else if (order.assignedWaiterId.isNotBlank()) {
            append("Waiter ${order.assignedWaiterId}")
        } else {
            append("Dining Service")
        }
    }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(
            width = if (isOver8Min) 2.dp else 1.dp,
            color = if (isOver8Min) AlthafColors.Crimson else AlthafColors.Border,
        ),
    ) {
        Column {
            // Card Header: Order Code + Strictly Permitted Waiter Name/ID + Server Kitchen Timer
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(AlthafColors.NavyPrimary)
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = order.orderCode,
                            color = Color.White,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.ExtraBold,
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        val statusBadgeColor = when (order.orderStatus) {
                            "READY" -> AlthafColors.Emerald
                            "PREPARING" -> AlthafColors.Amber
                            else -> AlthafColors.Sky
                        }
                        Surface(
                            color = statusBadgeColor,
                            shape = RoundedCornerShape(6.dp),
                        ) {
                            Text(
                                text = order.orderStatus,
                                color = Color.White,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp),
                            )
                        }
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Default.Person,
                            contentDescription = null,
                            tint = AlthafColors.Silver,
                            modifier = Modifier.size(14.dp),
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = "Waiter: $waiterLabel",
                            color = AlthafColors.Silver,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }

                // Live Server Kitchen Prep Timer (persists across kill/restart/lock)
                Surface(
                    color = if (isOver8Min) AlthafColors.Crimson else AlthafColors.NavySecondary,
                    shape = RoundedCornerShape(10.dp),
                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.25f)),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = Icons.Default.Schedule,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier.size(15.dp),
                        )
                        Spacer(modifier = Modifier.width(5.dp))
                        Column {
                            Text(
                                text = ServerTimeUtils.formatDurationMs(kitchenElapsedMs),
                                color = Color.White,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.ExtraBold,
                            )
                            Text(
                                text = if (allItemsDone) "Total Prep" else "Kitchen Time",
                                color = AlthafColors.Silver,
                                fontSize = 9.sp,
                            )
                        }
                    }
                }
            }

            // Server Timestamp Progression Strip (A/B Sync Metadata)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(0xFFF8FAFC))
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = "Admin Confirmed: ${ServerTimeUtils.formatClock(order.acceptedAt ?: order.kitchenSentAt)}",
                    fontSize = 11.sp,
                    color = AlthafColors.TextSecondary,
                )
                Text(
                    text = "Chef Rx Delay: ${ServerTimeUtils.formatDurationMs(intakeDelayMs)}",
                    fontSize = 11.sp,
                    color = AlthafColors.TextSecondary,
                )
            }
            HorizontalDivider(color = AlthafColors.Border)

            // Food Items List — Each Item has independent status & own [Ready to Serve] button
            Column(
                modifier = Modifier.padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                bundle.items.forEach { item ->
                    val lockKey = "${order.id}::${item.itemId}"
                    val itemElapsedMs = ServerTimeUtils.elapsedBetween(
                        startIso = kitchenStartIso,
                        endIso = item.kitchenReadyAt,
                        effectiveServerNowMs = effectiveServerNowMs,
                    )
                    KitchenDishRow(
                        item = item,
                        itemElapsedMs = itemElapsedMs,
                        effectiveServerNowMs = effectiveServerNowMs,
                        isSubmitting = lockKey in inFlightKeys,
                        onStartPrep = { onStartPrep(item.itemId, item.productName) },
                        onMarkReady = { onMarkReady(item.itemId, item.productName) },
                    )
                }
            }
        }
    }
}

@Composable
private fun KitchenDishRow(
    item: KitchenItem,
    itemElapsedMs: Long?,
    effectiveServerNowMs: Long,
    isSubmitting: Boolean,
    onStartPrep: () -> Unit,
    onMarkReady: () -> Unit,
) {
    val isReady = item.itemStatus == "READY"
    val isServed = item.itemStatus == "SERVED"
    val isCancelled = item.itemStatus == "CANCELLED"
    val isPreparing = item.itemStatus == "PREPARING"
    val prepElapsedMs = if (isPreparing && item.preparingAt != null) {
        ServerTimeUtils.elapsedBetween(item.preparingAt, null, effectiveServerNowMs)
    } else null

    Surface(
        shape = RoundedCornerShape(12.dp),
        color = when {
            isServed -> Color(0xFFF1F5F9)
            isReady -> AlthafColors.EmeraldBg
            isPreparing -> AlthafColors.AmberBg
            else -> Color.White
        },
        border = BorderStroke(
            1.dp,
            when {
                isReady -> AlthafColors.Emerald.copy(alpha = 0.45f)
                isPreparing -> AlthafColors.Amber.copy(alpha = 0.45f)
                isServed -> AlthafColors.Border
                else -> AlthafColors.Border
            },
        ),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        color = AlthafColors.NavyPrimary,
                        shape = RoundedCornerShape(6.dp),
                    ) {
                        Text(
                            text = "${item.quantity}x",
                            color = Color.White,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.ExtraBold,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                        )
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                        text = item.productName,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = AlthafColors.TextPrimary,
                    )
                }
                Spacer(modifier = Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = when {
                            isReady || isServed ->
                                "Prep: ${ServerTimeUtils.formatDurationMs(itemElapsedMs)} • Ready ${ServerTimeUtils.formatClock(item.kitchenReadyAt)}"
                            isPreparing ->
                                "Preparing: ${ServerTimeUtils.formatDurationMs(prepElapsedMs ?: itemElapsedMs)} • Total ${ServerTimeUtils.formatDurationMs(itemElapsedMs)}"
                            else ->
                                "Confirmed • Queue Timer: ${ServerTimeUtils.formatDurationMs(itemElapsedMs)}"
                        },
                        fontSize = 11.sp,
                        color = when {
                            isReady -> AlthafColors.Emerald
                            isPreparing -> AlthafColors.Amber
                            else -> AlthafColors.TextSecondary
                        },
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            Spacer(modifier = Modifier.width(10.dp))

            when {
                isServed -> {
                    Surface(
                        color = AlthafColors.NavyPrimary.copy(alpha = 0.1f),
                        shape = RoundedCornerShape(8.dp),
                    ) {
                        Text(
                            text = "SERVED",
                            color = AlthafColors.NavyPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }
                isReady -> {
                    Surface(
                        color = AlthafColors.Emerald,
                        shape = RoundedCornerShape(8.dp),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                imageVector = Icons.Default.CheckCircle,
                                contentDescription = null,
                                tint = Color.White,
                                modifier = Modifier.size(15.dp),
                            )
                            Spacer(modifier = Modifier.width(5.dp))
                            Text(
                                text = "READY",
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold,
                            )
                        }
                    }
                }
                isCancelled -> {
                    Text(text = "CANCELLED", color = AlthafColors.Crimson, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                else -> {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (!isPreparing) {
                            OutlinedButton(
                                onClick = onStartPrep,
                                enabled = !isSubmitting,
                                shape = RoundedCornerShape(9.dp),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 9.dp),
                            ) {
                                Text(
                                    text = "Start Prep",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                        }
                        Button(
                            onClick = onMarkReady,
                            enabled = !isSubmitting,
                            shape = RoundedCornerShape(9.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = AlthafColors.Emerald,
                                contentColor = Color.White,
                            ),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                        ) {
                            if (isSubmitting) {
                                CircularProgressIndicator(
                                    color = Color.White,
                                    modifier = Modifier.size(16.dp),
                                    strokeWidth = 2.dp,
                                )
                            } else {
                                Text(
                                    text = "Ready to Serve",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.ExtraBold,
                                )
                            }
                        }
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
                    text = "Connect this Chef app to your centralized Render HTTPS Backend URL or local PC server.",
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
                        text = if (info.ok) {
                            "OK • DB Connected (${info.latencyMs}ms)"
                        } else {
                            "Failed: ${info.message}"
                        },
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
