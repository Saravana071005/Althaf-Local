package com.althaffoodcourt.waiter.data

import android.content.Context
import com.althaffoodcourt.waiter.BuildConfig

class WaiterPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("althaf_waiter_prefs", Context.MODE_PRIVATE)

    fun getServerUrl(): String {
        val saved = prefs.getString(KEY_SERVER_URL, null)
        return normalizeServerUrl(saved ?: BuildConfig.DEFAULT_SERVER_URL)
    }

    fun setServerUrl(url: String) {
        prefs.edit().putString(KEY_SERVER_URL, normalizeServerUrl(url)).apply()
    }

    fun getToken(): String? = prefs.getString(KEY_TOKEN, null)?.takeIf { it.isNotBlank() }

    fun getUser(): WaiterUser? {
        val id = prefs.getString(KEY_USER_ID, null) ?: return null
        val adminId = prefs.getString(KEY_ADMIN_ID, null) ?: return null
        val name = prefs.getString(KEY_USER_NAME, null) ?: adminId
        val role = prefs.getString(KEY_USER_ROLE, null) ?: "WAITER"
        return WaiterUser(id = id, adminId = adminId, name = name, role = role)
    }

    fun saveSession(token: String, user: WaiterUser) {
        prefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_USER_ID, user.id)
            .putString(KEY_ADMIN_ID, user.adminId)
            .putString(KEY_USER_NAME, user.name)
            .putString(KEY_USER_ROLE, user.role)
            .apply()
    }

    fun clearSession() {
        prefs.edit()
            .remove(KEY_TOKEN)
            .remove(KEY_USER_ID)
            .remove(KEY_ADMIN_ID)
            .remove(KEY_USER_NAME)
            .remove(KEY_USER_ROLE)
            .apply()
    }

    fun isSoundEnabled(): Boolean = prefs.getBoolean(KEY_SOUND_ENABLED, true)

    fun setSoundEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_SOUND_ENABLED, enabled).apply()
    }

    companion object {
        private const val KEY_SERVER_URL = "server_base_url"
        private const val KEY_TOKEN = "auth_jwt_token"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_ADMIN_ID = "user_admin_id"
        private const val KEY_USER_NAME = "user_name"
        private const val KEY_USER_ROLE = "user_role"
        private const val KEY_SOUND_ENABLED = "sound_enabled"

        fun normalizeServerUrl(raw: String): String {
            var trimmed = raw.trim().trimEnd('/')
            if (trimmed.isBlank()) {
                return BuildConfig.DEFAULT_SERVER_URL
            }
            if (!trimmed.startsWith("http://", ignoreCase = true) &&
                !trimmed.startsWith("https://", ignoreCase = true)
            ) {
                trimmed = "http://$trimmed"
            }
            return trimmed
        }
    }
}
