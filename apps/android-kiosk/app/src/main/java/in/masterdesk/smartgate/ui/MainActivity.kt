package `in`.masterdesk.smartgate.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import `in`.masterdesk.smartgate.BuildConfig
import `in`.masterdesk.smartgate.databinding.ActivityMainBinding
import `in`.masterdesk.smartgate.kiosk.AppMode
import `in`.masterdesk.smartgate.kiosk.ModeUrls
import `in`.masterdesk.smartgate.security.OriginPolicy
import `in`.masterdesk.smartgate.storage.KioskConfigStore

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var configStore: KioskConfigStore

    private var currentMode: AppMode = AppMode.STUDENT_KIOSK
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingFileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var connectivityCallback: ConnectivityManager.NetworkCallback? = null

    private val uiHandler = Handler(Looper.getMainLooper())
    private var ownerIdleDeadlineMs: Long = 0L

    private val ownerIdleTicker = object : Runnable {
        override fun run() {
            if (currentMode != AppMode.OWNER_MANAGEMENT) return
            val remainingMs = ownerIdleDeadlineMs - System.currentTimeMillis()
            if (remainingMs <= 0L) {
                Toast.makeText(
                    this@MainActivity,
                    "Owner session auto-locked for kiosk security.",
                    Toast.LENGTH_SHORT,
                ).show()
                exitOwnerModeToStudentKiosk()
                return
            }
            val totalSec = (remainingMs / 1000L).toInt()
            val mm = totalSec / 60
            val ss = totalSec % 60
            binding.ownerCountdownText.text = String.format("%02d:%02d", mm, ss)
            uiHandler.postDelayed(this, 1000L)
        }
    }

    private val cameraPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                binding.cameraPermissionOverlay.visibility = View.GONE
                pendingWebPermissionRequest?.let { req ->
                    if (OriginPolicy.isAllowedCameraOrigin(
                            req.origin?.toString(),
                            configStore.getLibraryBaseUrl(),
                        )
                    ) {
                        req.grant(req.resources)
                    } else {
                        req.deny()
                    }
                    pendingWebPermissionRequest = null
                }
                if (binding.kioskWebView.url.isNullOrBlank()) {
                    loadCurrentModeUrl()
                }
            } else {
                pendingWebPermissionRequest?.deny()
                pendingWebPermissionRequest = null
                showCameraPermissionGate(permanentlyDenied = !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA))
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val cb = pendingFileChooserCallback
            pendingFileChooserCallback = null
            if (cb == null) return@registerForActivityResult
            if (result.resultCode == RESULT_OK) {
                val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
                cb.onReceiveValue(uris)
            } else {
                cb.onReceiveValue(null)
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        configStore = KioskConfigStore(this)
        setupWebView()
        setupControls()
        setupBackNavigation()
        registerNetworkMonitor()

        applyModeUi(AppMode.STUDENT_KIOSK)
        if (hasCameraPermission()) {
            binding.cameraPermissionOverlay.visibility = View.GONE
            loadCurrentModeUrl()
        } else {
            showCameraPermissionGate(permanentlyDenied = false)
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun dispatchTouchEvent(ev: MotionEvent?): Boolean {
        if (currentMode == AppMode.OWNER_MANAGEMENT) {
            resetOwnerIdleDeadline()
        }
        return super.dispatchTouchEvent(ev)
    }

    private fun setupControls() {
        binding.btnGrantCamera.setOnClickListener {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }

        binding.btnOpenAppSettings.setOnClickListener {
            val intent = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", packageName, null),
            )
            startActivity(intent)
        }

        binding.btnRetryConnection.setOnClickListener {
            updateOfflineBanner(isNetworkConnected())
            binding.kioskWebView.reload()
        }

        binding.btnEnterOwnerMode.setOnClickListener {
            AdminAuthDialog.showUnlockOrSetup(this, configStore) {
                enterOwnerManagementMode()
            }
        }

        binding.btnLockAndReturn.setOnClickListener {
            exitOwnerModeToStudentKiosk()
        }

        binding.btnKioskSettings.setOnClickListener {
            AdminAuthDialog.showKioskSettingsDialog(this, configStore) { urlChanged ->
                applyWindowScreenPolicy()
                resetOwnerIdleDeadline()
                if (urlChanged) {
                    loadCurrentModeUrl()
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val wv = binding.kioskWebView
        val settings = wv.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        @Suppress("DEPRECATION")
        settings.allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        settings.allowUniversalAccessFromFileURLs = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        settings.safeBrowsingEnabled = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(false)

        if (configStore.getLastLoadedAppVersionCode() != BuildConfig.VERSION_CODE) {
            // Purge stale cached HTML/JS from earlier APK versions while leaving paired localStorage intact.
            wv.clearCache(true)
            configStore.setLastLoadedAppVersionCode(BuildConfig.VERSION_CODE)
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, false)

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url?.toString()
                if (!request.isForMainFrame) {
                    return !OriginPolicy.isSameOrigin(url, configStore.getLibraryBaseUrl())
                }
                val allowed = OriginPolicy.isMainFrameNavigationAllowed(
                    requestUrl = url,
                    configuredOrigin = configStore.getLibraryBaseUrl(),
                    mode = currentMode,
                )
                if (!allowed) {
                    Toast.makeText(
                        this@MainActivity,
                        if (currentMode == AppMode.STUDENT_KIOSK) {
                            "Navigation locked to Student Attendance Scanner."
                        } else {
                            "Blocked untrusted or external URL."
                        },
                        Toast.LENGTH_SHORT,
                    ).show()
                }
                return !allowed
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                binding.webProgressBar.visibility = View.GONE
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?,
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    updateOfflineBanner(isNetworkConnected())
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    binding.webProgressBar.visibility = View.VISIBLE
                    binding.webProgressBar.progress = newProgress
                } else {
                    binding.webProgressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val reqOrigin = request.origin?.toString()
                    if (!OriginPolicy.isAllowedCameraOrigin(reqOrigin, configStore.getLibraryBaseUrl())) {
                        request.deny()
                        return@runOnUiThread
                    }
                    val videoRequested = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                    if (!videoRequested) {
                        request.deny()
                        return@runOnUiThread
                    }
                    if (hasCameraPermission()) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        pendingWebPermissionRequest = request
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                if (pendingWebPermissionRequest == request) {
                    pendingWebPermissionRequest = null
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                // Only Owner Mode B needs optional image file chooser
                if (currentMode != AppMode.OWNER_MANAGEMENT) {
                    filePathCallback.onReceiveValue(null)
                    return false
                }
                pendingFileChooserCallback?.onReceiveValue(null)
                pendingFileChooserCallback = filePathCallback
                val intent = runCatching { fileChooserParams.createIntent() }.getOrNull()
                    ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "image/*"
                    }
                return runCatching {
                    fileChooserLauncher.launch(intent)
                    true
                }.getOrElse {
                    pendingFileChooserCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }
        }
    }

    private fun enterOwnerManagementMode() {
        currentMode = AppMode.OWNER_MANAGEMENT
        applyModeUi(AppMode.OWNER_MANAGEMENT)
        resetOwnerIdleDeadline()
        uiHandler.removeCallbacks(ownerIdleTicker)
        uiHandler.post(ownerIdleTicker)
        loadCurrentModeUrl()
    }

    private fun exitOwnerModeToStudentKiosk() {
        uiHandler.removeCallbacks(ownerIdleTicker)
        currentMode = AppMode.STUDENT_KIOSK

        // 1. Revoke server Owner refresh session cleanly if reachable, then wipe ALL WebView cookies.
        //    /kiosk uses X-Kiosk-Token in localStorage (zero cookies), so scanner pairing stays intact.
        binding.kioskWebView.evaluateJavascript(
            "(async () => { try { await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'include' }); } catch {} })();",
            null,
        )
        val cm = CookieManager.getInstance()
        cm.removeAllCookies {
            cm.flush()
            runOnUiThread {
                binding.kioskWebView.clearHistory()
                binding.kioskWebView.clearFormData()
                applyModeUi(AppMode.STUDENT_KIOSK)
                loadCurrentModeUrl()
            }
        }
    }

    private fun applyModeUi(mode: AppMode) {
        // Unified Kiosk Owner Access lives inside the server-enforced /kiosk UI; keep duplicate native pill hidden.
        binding.btnEnterOwnerMode.visibility = View.GONE
        if (mode == AppMode.STUDENT_KIOSK) {
            binding.ownerModeBar.visibility = View.GONE
            setImmersiveMode(enabled = true)
        } else {
            binding.ownerModeBar.visibility = View.VISIBLE
            setImmersiveMode(enabled = false)
        }
        applyWindowScreenPolicy()
    }

    private fun loadCurrentModeUrl() {
        val base = configStore.getLibraryBaseUrl()
        val url = when (currentMode) {
            AppMode.STUDENT_KIOSK -> ModeUrls.studentScannerUrl(base)
            AppMode.OWNER_MANAGEMENT -> ModeUrls.ownerManagementEntryUrl(base)
        }
        val headers = mapOf(
            "Cache-Control" to "no-cache, no-store, max-age=0",
            "Pragma" to "no-cache",
        )
        binding.kioskWebView.loadUrl(url, headers)
    }

    private fun resetOwnerIdleDeadline() {
        ownerIdleDeadlineMs = System.currentTimeMillis() + configStore.getAutoLockMinutes() * 60_000L
    }

    private fun applyWindowScreenPolicy() {
        val keepAwake = currentMode == AppMode.STUDENT_KIOSK && configStore.isKeepScreenAwake()
        if (keepAwake) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    private fun setImmersiveMode(enabled: Boolean) {
        WindowCompat.setDecorFitsSystemWindows(window, !enabled)
        val controller = WindowInsetsControllerCompat(window, binding.root)
        if (enabled) {
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (currentMode == AppMode.STUDENT_KIOSK) {
                        val currentUrl = binding.kioskWebView.url.orEmpty()
                        if (currentUrl.contains("/kiosk/enroll") && binding.kioskWebView.canGoBack()) {
                            // Returning to /kiosk clears the active PIN window cleanly while preserving the 12h session.
                            binding.kioskWebView.goBack()
                        }
                        return
                    }
                    if (binding.kioskWebView.canGoBack()) {
                        binding.kioskWebView.goBack()
                    } else {
                        exitOwnerModeToStudentKiosk()
                    }
                }
            },
        )
    }

    private fun hasCameraPermission(): Boolean {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun showCameraPermissionGate(permanentlyDenied: Boolean) {
        binding.cameraPermissionOverlay.visibility = View.VISIBLE
        binding.btnOpenAppSettings.visibility = if (permanentlyDenied) View.VISIBLE else View.GONE
    }

    private fun registerNetworkMonitor() {
        val cm = getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager
        updateOfflineBanner(isNetworkConnected())
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                runOnUiThread {
                    val wasOffline = binding.offlineBanner.visibility == View.VISIBLE
                    updateOfflineBanner(true)
                    if (wasOffline) {
                        binding.kioskWebView.reload()
                    }
                }
            }

            override fun onLost(network: Network) {
                runOnUiThread {
                    updateOfflineBanner(isNetworkConnected())
                }
            }
        }
        connectivityCallback = callback
        cm.registerDefaultNetworkCallback(callback)
    }

    private fun isNetworkConnected(): Boolean {
        val cm = getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager
        val active = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun updateOfflineBanner(online: Boolean) {
        binding.offlineBanner.visibility = if (online) View.GONE else View.VISIBLE
    }

    override fun onDestroy() {
        uiHandler.removeCallbacks(ownerIdleTicker)
        connectivityCallback?.let { cb ->
            val cm = getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager
            runCatching { cm.unregisterNetworkCallback(cb) }
        }
        binding.kioskWebView.destroy()
        super.onDestroy()
    }
}
