package `in`.masterdesk.smartgate.security

import `in`.masterdesk.smartgate.kiosk.AppMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OriginPolicyTest {

    private val origin = "https://test5.library.masterdesk.in"

    @Test
    fun `normalizes valid HTTPS library subdomains and custom domains, rejects cleartext and userinfo`() {
        assertEquals(
            "https://test5.library.masterdesk.in",
            OriginPolicy.normalizeHttpsOrigin("test5.library.masterdesk.in/"),
        )
        assertEquals(
            "https://portal.apexstudy.in",
            OriginPolicy.normalizeHttpsOrigin("HTTPS://Portal.ApexStudy.IN"),
        )
        assertNull(OriginPolicy.normalizeHttpsOrigin("http://test5.library.masterdesk.in"))
        assertNull(OriginPolicy.normalizeHttpsOrigin("https://user:pass@test5.library.masterdesk.in"))
        assertNull(OriginPolicy.normalizeHttpsOrigin("https://192.168.1.10"))
        assertNull(OriginPolicy.normalizeHttpsOrigin("https://localhost"))
    }

    @Test
    fun `Mode A Student Kiosk strictly pins main-frame navigation to kiosk and scoped enroll routes on same origin`() {
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/kiosk", origin, AppMode.STUDENT_KIOSK))
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/kiosk/", origin, AppMode.STUDENT_KIOSK))
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/kiosk/enroll", origin, AppMode.STUDENT_KIOSK))
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/kiosk/enroll/", origin, AppMode.STUDENT_KIOSK))

        // Block owner, login, admin, external sites, and other tenant subdomains from Mode A
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("$origin/owner", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("$origin/owner/gate", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("$origin/login", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("$origin/admin", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("https://other.library.masterdesk.in/kiosk", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("https://evil.example.com/kiosk", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("file:///etc/passwd", origin, AppMode.STUDENT_KIOSK))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("javascript:alert(1)", origin, AppMode.STUDENT_KIOSK))
    }

    @Test
    fun `Mode B Owner Management permits only same-origin auth and owner routes`() {
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/login?next=%2Fowner%2Fgate", origin, AppMode.OWNER_MANAGEMENT))
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/owner", origin, AppMode.OWNER_MANAGEMENT))
        assertTrue(OriginPolicy.isMainFrameNavigationAllowed("$origin/owner/gate?tab=enrollment", origin, AppMode.OWNER_MANAGEMENT))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("$origin/admin", origin, AppMode.OWNER_MANAGEMENT))
        assertFalse(OriginPolicy.isMainFrameNavigationAllowed("https://evil.example.com/owner", origin, AppMode.OWNER_MANAGEMENT))
    }

    @Test
    fun `Camera WebView permission grants strictly require matching HTTPS origin`() {
        assertTrue(OriginPolicy.isAllowedCameraOrigin("https://test5.library.masterdesk.in/", origin))
        assertFalse(OriginPolicy.isAllowedCameraOrigin("http://test5.library.masterdesk.in", origin))
        assertFalse(OriginPolicy.isAllowedCameraOrigin("https://evil.masterdesk.in", origin))
    }
}
