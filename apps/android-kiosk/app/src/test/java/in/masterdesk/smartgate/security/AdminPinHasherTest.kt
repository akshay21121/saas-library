package `in`.masterdesk.smartgate.security

import `in`.masterdesk.smartgate.kiosk.ModeUrls
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AdminPinHasherTest {

    @Test
    fun `hashes and verifies 6 to 8 digit PIN with per-PIN random salt`() {
        assertFalse(AdminPinHasher.isValidNewPin("12345"))
        assertFalse(AdminPinHasher.isValidNewPin("000000"))
        assertFalse(AdminPinHasher.isValidNewPin("abc123"))
        assertTrue(AdminPinHasher.isValidNewPin("482913"))

        val (salt1, hash1) = AdminPinHasher.hashPin("482913")
        val (salt2, hash2) = AdminPinHasher.hashPin("482913")
        assertNotEquals(salt1, salt2)
        assertNotEquals(hash1, hash2)

        assertTrue(AdminPinHasher.verifyPin("482913", salt1, hash1))
        assertFalse(AdminPinHasher.verifyPin("482914", salt1, hash1))
        assertFalse(AdminPinHasher.verifyPin("482913", null, hash1))
    }

    @Test
    fun `constructs safe Mode A scanner URL and Mode B Smart Gate enrollment redirect URL`() {
        val origin = "https://test5.library.masterdesk.in"
        assertEquals(
            "https://test5.library.masterdesk.in/kiosk",
            ModeUrls.studentScannerUrl(origin),
        )
        assertEquals(
            "https://test5.library.masterdesk.in/login?next=%2Fowner%2Fgate%3Ftab%3Denrollment",
            ModeUrls.ownerManagementEntryUrl(origin),
        )
    }
}
