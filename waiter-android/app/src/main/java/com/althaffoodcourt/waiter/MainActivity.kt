package com.althaffoodcourt.waiter

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.althaffoodcourt.waiter.ui.WaiterRootScreen
import com.althaffoodcourt.waiter.ui.WaiterViewModel
import com.althaffoodcourt.waiter.ui.theme.AlthafWaiterTheme

class MainActivity : ComponentActivity() {
    private val waiterViewModel: WaiterViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            AlthafWaiterTheme {
                val state by waiterViewModel.uiState.collectAsState()
                WaiterRootScreen(state = state, vm = waiterViewModel)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        waiterViewModel.onAppResumed()
    }

    override fun onPause() {
        waiterViewModel.onAppPaused()
        super.onPause()
    }
}
