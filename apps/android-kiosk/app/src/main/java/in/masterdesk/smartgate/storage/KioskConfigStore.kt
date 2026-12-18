package `in`.masterdesk.smartgate.storage

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import `in`.masterdesk.smartgate.BuildConfig
import `in`.masterdesk.smartgate.security.AdminPinHasher
import `in`.masterdesk.smartgate.security.OriginPolicy

/**
 * Android Keystore-backed encrypted local configuration for Kiosk URL,
 * Admin PIN hash/salt, failed-attempt lockout state, and Mode B idle timeout.
 */
class KioskConfigStore(context: Context) {

    private val prefs: SharedPreferences

    init {
        val masterKey = MasterKey.Builder(context.applicationContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        prefs = EncryptedSharedPreferences.create(
            context.applicationContext,
            PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    fun getLibraryBaseUrl(): String {
        val stored = prefs.getString(KEY_BASE_URL, null)
        return stored?.let { OriginPolicy.normalizeHttpsOrigin(it) } ?: BuildConfig.DEFAULT_LIBRARY_URL
    }

    fun setLibraryBaseUrl(rawUrl: String): Boolean {
        val normalized = OriginPolicy.normalizeHttpsOrigin(rawUrl) ?: return false
        prefs.edit().putString(KEY_BASE_URL, normalized).apply()
        return true
    }

    fun isAdminPinConfigured(): Boolean {
        val salt = prefs.getString(KEY_PIN_SALT, null)
        val hash = prefs.getString(KEY_PIN_HASH, null)
        return !salt.isNullOrBlank() && !hash.isNullOrBlank()
    }

    fun saveAdminPin(newPin: String): Boolean {
        if (!AdminPinHasher.isValidNewPin(newPin)) return false
        val (salt, hash) = AdminPinHasher.hashPin(newPin)
        prefs.edit()
            .putString(KEY_PIN_SALT, salt)
            .putString(KEY_PIN_HASH, hash)
            .putInt(KEY_FAILED_ATTEMPTS, 0)
            .putLong(KEY_LOCKOUT_UNTIL_MS, 0L)
            .apply()
        return true
    }

    fun getRemainingLockoutSeconds(nowMs: Long = System.currentTimeMillis()): Long {
        val until = prefs.getLong(KEY_LOCKOUT_UNTIL_MS, 0L)
        if (until <= nowMs) return 0L
        return ((until - nowMs) / 1000L) + 1L
    }

    fun verifyAdminPinWithLockout(candidatePin: String, nowMs: Long = System.currentTimeMillis()): PinVerifyResult {
        val rem = getRemainingLockoutSeconds(nowMs)
        if (rem > 0L) {
            return PinVerifyResult.LockedOut(rem)
        }
        val salt = prefs.getString(KEY_PIN_SALT, null)
        val hash = prefs.getString(KEY_PIN_HASH, null)
        if (AdminPinHasher.verifyPin(candidatePin, salt, hash)) {
            prefs.edit()
                .putInt(KEY_FAILED_ATTEMPTS, 0)
                .putLong(KEY_LOCKOUT_UNTIL_MS, 0L)
                .apply()
            return PinVerifyResult.Success
        }

        val fails = prefs.getInt(KEY_FAILED_ATTEMPTS, 0) + 1
        if (fails >= MAX_PIN_ATTEMPTS) {
            prefs.edit()
                .putInt(KEY_FAILED_ATTEMPTS, 0)
                .putLong(KEY_LOCKOUT_UNTIL_MS, nowMs + LOCKOUT_DURATION_MS)
                .apply()
            return PinVerifyResult.LockedOut(LOCKOUT_DURATION_MS / 1000L)
        }
        prefs.edit().putInt(KEY_FAILED_ATTEMPTS, fails).apply()
        return PinVerifyResult.Invalid(MAX_PIN_ATTEMPTS - fails)
    }

    fun getAutoLockMinutes(): Int {
        return prefs.getInt(KEY_AUTO_LOCK_MINUTES, DEFAULT_AUTO_LOCK_MINUTES).coerceIn(1, 30)
    }

    fun setAutoLockMinutes(minutes: Int) {
        prefs.edit().putInt(KEY_AUTO_LOCK_MINUTES, minutes.coerceIn(1, 30)).apply()
    }

    fun isKeepScreenAwake(): Boolean {
        return prefs.getBoolean(KEY_KEEP_SCREEN_AWAKE, true)
    }

    fun setKeepScreenAwake(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_KEEP_SCREEN_AWAKE, enabled).apply()
    }

    fun getLastLoadedAppVersionCode(): Int {
        return prefs.getInt(KEY_LAST_LOADED_VERSION_CODE, 0)
    }

    fun setLastLoadedAppVersionCode(versionCode: Int) {
        prefs.edit().putInt(KEY_LAST_LOADED_VERSION_CODE, versionCode).apply()
    }

    sealed class PinVerifyResult {
        data object Success : PinVerifyResult()
        data class Invalid(val remainingAttempts: Int) : PinVerifyResult()
        data class LockedOut(val secondsRemaining: Long) : PinVerifyResult()
    }

    companion object {
        private const val PREFS_NAME = "masterdesk_smart_gate_encrypted_prefs"
        private const val KEY_BASE_URL = "library_base_url"
        private const val KEY_PIN_SALT = "admin_pin_salt"
        private const val KEY_PIN_HASH = "admin_pin_hash"
        private const val KEY_FAILED_ATTEMPTS = "failed_pin_attempts"
        private const val KEY_LOCKOUT_UNTIL_MS = "pin_lockout_until_ms"
        private const val KEY_AUTO_LOCK_MINUTES = "owner_auto_lock_minutes"
        private const val KEY_KEEP_SCREEN_AWAKE = "keep_screen_awake"
        private const val KEY_LAST_LOADED_VERSION_CODE = "last_loaded_app_version_code"

        private const val MAX_PIN_ATTEMPTS = 5
        private const val LOCKOUT_DURATION_MS = 60_000L
        private const val DEFAULT_AUTO_LOCK_MINUTES = 5
    }
}
