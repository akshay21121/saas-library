package `in`.masterdesk.smartgate.kiosk

import java.net.URLEncoder
import java.nio.charset.StandardCharsets

enum class AppMode {
    /** Default entrance scanner mode strictly locked to `/kiosk`. */
    STUDENT_KIOSK,

    /** Admin-authenticated mode opening Owner Smart Gate Face Enrollment. */
    OWNER_MANAGEMENT,
}

object ModeUrls {
    private const val OWNER_ENROLLMENT_PATH = "/owner/gate?tab=enrollment"

    fun studentScannerUrl(configuredOrigin: String): String {
        val base = configuredOrigin.trimEnd('/')
        return "$base/kiosk"
    }

    fun ownerManagementEntryUrl(configuredOrigin: String): String {
        val base = configuredOrigin.trimEnd('/')
        val encodedNext = URLEncoder.encode(OWNER_ENROLLMENT_PATH, StandardCharsets.UTF_8.name())
        return "$base/login?next=$encodedNext"
    }
}
