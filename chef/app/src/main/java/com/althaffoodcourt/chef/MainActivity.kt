package com.althaffoodcourt.chef

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.althaffoodcourt.chef.ui.ChefRootScreen
import com.althaffoodcourt.chef.ui.ChefViewModel
import com.althaffoodcourt.chef.ui.theme.AlthafChefTheme

class MainActivity : ComponentActivity() {
    private val chefViewModel: ChefViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            AlthafChefTheme {
                val state by chefViewModel.uiState.collectAsState()
                ChefRootScreen(state = state, vm = chefViewModel)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        chefViewModel.onAppResumed()
    }

    override fun onPause() {
        chefViewModel.onAppPaused()
        super.onPause()
    }
}
