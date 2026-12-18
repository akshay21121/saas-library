package `in`.masterdesk.smartgate.ui

import android.app.ActivityManager
import android.content.Context
import android.view.LayoutInflater
import android.view.View
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import `in`.masterdesk.smartgate.databinding.DialogAdminPinBinding
import `in`.masterdesk.smartgate.databinding.DialogKioskSettingsBinding
import `in`.masterdesk.smartgate.security.AdminPinHasher
import `in`.masterdesk.smartgate.security.OriginPolicy
import `in`.masterdesk.smartgate.storage.KioskConfigStore

object AdminAuthDialog {

    fun showUnlockOrSetup(
        activity: AppCompatActivity,
        store: KioskConfigStore,
        onAuthorized: () -> Unit,
    ) {
        val isFirstSetup = !store.isAdminPinConfigured()
        showPinDialog(
            activity = activity,
            store = store,
            forceSetupMode = isFirstSetup,
            allowBiometric = !isFirstSetup,
            onAuthorized = onAuthorized,
        )
    }

    fun showChangePinDialog(
        activity: AppCompatActivity,
        store: KioskConfigStore,
        onSaved: () -> Unit,
    ) {
        showPinDialog(
            activity = activity,
            store = store,
            forceSetupMode = true,
            allowBiometric = false,
            onAuthorized = onSaved,
        )
    }

    private fun showPinDialog(
        activity: AppCompatActivity,
        store: KioskConfigStore,
        forceSetupMode: Boolean,
        allowBiometric: Boolean,
        onAuthorized: () -> Unit,
    ) {
        val binding = DialogAdminPinBinding.inflate(LayoutInflater.from(activity))

        if (forceSetupMode) {
            binding.pinDialogSubtitle.text =
                "Set a local 6-8 digit Kiosk Admin PIN to protect switching into Owner Mode."
            binding.layoutPinConfirm.visibility = View.VISIBLE
        } else {
            val remSec = store.getRemainingLockoutSeconds()
            if (remSec > 0) {
                binding.pinDialogError.visibility = View.VISIBLE
                binding.pinDialogError.text = "Too many invalid attempts. Wait ${remSec}s."
            }
        }

        val canBiometric = allowBiometric && canUseDeviceBiometricOrCredential(activity)
        val dialog = MaterialAlertDialogBuilder(activity)
            .setTitle(if (forceSetupMode) "Configure Kiosk Admin PIN" else "Owner Verification")
            .setView(binding.root)
            .setNegativeButton("Cancel", null)
            .setPositiveButton(if (forceSetupMode) "Save & Open Owner Mode" else "Unlock", null)
            .create()

        if (canBiometric) {
            binding.btnUseBiometric.visibility = View.VISIBLE
            binding.btnUseBiometric.setOnClickListener {
                launchBiometricPrompt(
                    activity = activity,
                    onSuccess = {
                        dialog.dismiss()
                        onAuthorized()
                    },
                    onError = { msg ->
                        binding.pinDialogError.visibility = View.VISIBLE
                        binding.pinDialogError.text = msg
                    },
                )
            }
        }

        dialog.setOnShowListener {
            val positive = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            positive.setOnClickListener {
                val pin1 = binding.inputPinPrimary.text?.toString()?.trim().orEmpty()
                if (forceSetupMode) {
                    val pin2 = binding.inputPinConfirm.text?.toString()?.trim().orEmpty()
                    if (!AdminPinHasher.isValidNewPin(pin1)) {
                        binding.pinDialogError.visibility = View.VISIBLE
                        binding.pinDialogError.text =
                            "Enter 6-8 digits (cannot be all identical digits)."
                        return@setOnClickListener
                    }
                    if (pin1 != pin2) {
                        binding.pinDialogError.visibility = View.VISIBLE
                        binding.pinDialogError.text = "PIN entries do not match."
                        return@setOnClickListener
                    }
                    if (store.saveAdminPin(pin1)) {
                        dialog.dismiss()
                        onAuthorized()
                    }
                } else {
                    when (val res = store.verifyAdminPinWithLockout(pin1)) {
                        is KioskConfigStore.PinVerifyResult.Success -> {
                            dialog.dismiss()
                            onAuthorized()
                        }
                        is KioskConfigStore.PinVerifyResult.Invalid -> {
                            binding.pinDialogError.visibility = View.VISIBLE
                            binding.pinDialogError.text =
                                "Incorrect PIN. ${res.remainingAttempts} attempt(s) left before 60s lockout."
                        }
                        is KioskConfigStore.PinVerifyResult.LockedOut -> {
                            binding.pinDialogError.visibility = View.VISIBLE
                            binding.pinDialogError.text =
                                "Locked out. Try again in ${res.secondsRemaining}s."
                        }
                    }
                }
            }
        }

        dialog.show()
    }

    fun showKioskSettingsDialog(
        activity: AppCompatActivity,
        store: KioskConfigStore,
        onSettingsApplied: (urlChanged: Boolean) -> Unit,
    ) {
        val binding = DialogKioskSettingsBinding.inflate(LayoutInflater.from(activity))
        val prevUrl = store.getLibraryBaseUrl()
        binding.inputLibraryUrl.setText(prevUrl)
        binding.inputAutoLockMinutes.setText(store.getAutoLockMinutes().toString())
        binding.switchKeepScreenOn.isChecked = store.isKeepScreenAwake()

        val am = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val isPinned = am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
        binding.btnToggleAppPinning.text =
            if (isPinned) "Unpin App Screen" else "Pin App Screen (Kiosk Lock Task)"

        binding.btnToggleAppPinning.setOnClickListener {
            val currentlyPinned = am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
            runCatching {
                if (currentlyPinned) {
                    activity.stopLockTask()
                } else {
                    activity.startLockTask()
                }
            }
            val nowPinned = am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
            binding.btnToggleAppPinning.text =
                if (nowPinned) "Unpin App Screen" else "Pin App Screen (Kiosk Lock Task)"
        }

        binding.btnChangeAdminPin.setOnClickListener {
            showChangePinDialog(activity, store) {
                binding.settingsErrorText.visibility = View.VISIBLE
                binding.settingsErrorText.setTextColor(0xFF059669.toInt())
                binding.settingsErrorText.text = "Kiosk Admin PIN updated."
            }
        }

        val dialog = MaterialAlertDialogBuilder(activity)
            .setTitle("Kiosk Device Settings")
            .setView(binding.root)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Save", null)
            .create()

        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val urlInput = binding.inputLibraryUrl.text?.toString().orEmpty()
                val normalized = OriginPolicy.normalizeHttpsOrigin(urlInput)
                if (normalized == null) {
                    binding.settingsErrorText.visibility = View.VISIBLE
                    binding.settingsErrorText.setTextColor(0xFFDC2626.toInt())
                    binding.settingsErrorText.text =
                        "Enter a valid HTTPS library URL (e.g. https://test5.library.masterdesk.in)."
                    return@setOnClickListener
                }
                val mins = binding.inputAutoLockMinutes.text?.toString()?.toIntOrNull() ?: 5
                store.setLibraryBaseUrl(normalized)
                store.setAutoLockMinutes(mins)
                store.setKeepScreenAwake(binding.switchKeepScreenOn.isChecked)
                dialog.dismiss()
                onSettingsApplied(normalized != prevUrl)
            }
        }

        dialog.show()
    }

    private fun canUseDeviceBiometricOrCredential(activity: AppCompatActivity): Boolean {
        val manager = BiometricManager.from(activity)
        val result = manager.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or
                BiometricManager.Authenticators.DEVICE_CREDENTIAL,
        )
        return result == BiometricManager.BIOMETRIC_SUCCESS
    }

    private fun launchBiometricPrompt(
        activity: AppCompatActivity,
        onSuccess: () -> Unit,
        onError: (String) -> Unit,
    ) {
        val executor = ContextCompat.getMainExecutor(activity)
        val prompt = BiometricPrompt(
            activity,
            executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    onSuccess()
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    if (errorCode != BiometricPrompt.ERROR_USER_CANCELED &&
                        errorCode != BiometricPrompt.ERROR_NEGATIVE_BUTTON
                    ) {
                        onError(errString.toString())
                    }
                }
            },
        )
        val info = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Owner Authentication")
            .setSubtitle("Verify device owner identity to manage student faces")
            .setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL,
            )
            .build()
        prompt.authenticate(info)
    }
}
