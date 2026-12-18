package `in`.masterdesk.smartgate.security

import `in`.masterdesk.smartgate.kiosk.AppMode
import java.net.URI

/**
 * Pure URL & WebView security policy enforcing strict HTTPS-only navigation,
 * mode-specific route boundaries, and origin-pinned camera grants.
 */
object OriginPolicy {

    private val HOST_REGEX = Regex("^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$")
    private val IPV4_REGEX = Regex("^\\d{1,3}(?:\\.\\d{1,3}){3}$")

    fun normalizeHttpsOrigin(rawInput: String): String? {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) return null
        val withScheme = if (trimmed.contains("://")) trimmed else "https://$trimmed"
        val uri = runCatching { URI(withScheme) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (!uri.userInfo.isNullOrBlank()) return null
        val host = uri.host?.lowercase() ?: return null
        if (host == "localhost" || IPV4_REGEX.matches(host) || !HOST_REGEX.matches(host)) {
            return null
        }
        val port = uri.port
        val portSuffix = if (port > 0 && port != 443) ":$port" else ""
        return "https://$host$portSuffix"
    }

    fun isSameOrigin(targetUrl: String?, configuredOrigin: String): Boolean {
        if (targetUrl.isNullOrBlank()) return false
        val target = runCatching { URI(targetUrl.trim()) }.getOrNull() ?: return false
        val origin = runCatching { URI(configuredOrigin.trim()) }.getOrNull() ?: return false
        if (!target.scheme.equals("https", ignoreCase = true)) return false
        if (!target.userInfo.isNullOrBlank()) return false
        val targetHost = target.host?.lowercase() ?: return false
        val originHost = origin.host?.lowercase() ?: return false
        val targetPort = if (target.port == 443 || target.port == -1) 443 else target.port
        val originPort = if (origin.port == 443 || origin.port == -1) 443 else origin.port
        return targetHost == originHost && targetPort == originPort
    }

    fun isMainFrameNavigationAllowed(
        requestUrl: String?,
        configuredOrigin: String,
        mode: AppMode,
    ): Boolean {
        if (!isSameOrigin(requestUrl, configuredOrigin)) return false
        val uri = runCatching { URI(requestUrl!!.trim()) }.getOrNull() ?: return false
        val path = uri.rawPath?.ifEmpty { "/" } ?: "/"

        return when (mode) {
            AppMode.STUDENT_KIOSK -> {
                // Mode A permits only the Student Scanner (/kiosk) and Scoped Kiosk Enrollment (/kiosk/enroll).
                // Full Owner portal (/owner), /login, /admin, and external origins remain strictly blocked.
                path == "/kiosk" ||
                    path == "/kiosk/" ||
                    path == "/kiosk/enroll" ||
                    path == "/kiosk/enroll/"
            }
            AppMode.OWNER_MANAGEMENT -> {
                // Owner Mode B allows only owner portal, auth/OTP, and kiosk verification routes on the same origin
                path == "/kiosk" ||
                    path == "/login" ||
                    path == "/forgot-password" ||
                    path == "/reset-password" ||
                    path == "/activate" ||
                    path == "/owner" ||
                    path.startsWith("/owner/")
            }
        }
    }

    fun isAllowedCameraOrigin(permissionOrigin: String?, configuredOrigin: String): Boolean {
        return isSameOrigin(permissionOrigin, configuredOrigin)
    }
}
