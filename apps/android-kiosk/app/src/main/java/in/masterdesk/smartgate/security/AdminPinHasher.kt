package `in`.masterdesk.smartgate.security

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * Local Kiosk Admin PIN hashing using PBKDF2WithHmacSHA256 (120,000 iterations)
 * and constant-time comparison. Never stores or ships a hardcoded admin PIN.
 */
object AdminPinHasher {
    private const val ITERATIONS = 120_000
    private const val KEY_LENGTH_BITS = 256
    private const val SALT_BYTES = 16
    private val PIN_REGEX = Regex("^\\d{6,8}$")

    fun isValidNewPin(pin: String): Boolean {
        if (!PIN_REGEX.matches(pin)) return false
        // Reject trivial all-identical digit PINs such as 000000 or 111111
        return pin.toSet().size > 1
    }

    fun hashPin(pin: String, existingSaltBase64: String? = null): Pair<String, String> {
        val salt = if (existingSaltBase64 != null) {
            Base64.getDecoder().decode(existingSaltBase64)
        } else {
            ByteArray(SALT_BYTES).also { SecureRandom().nextBytes(it) }
        }
        val spec = PBEKeySpec(pin.toCharArray(), salt, ITERATIONS, KEY_LENGTH_BITS)
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val derived = try {
            factory.generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
        val saltB64 = Base64.getEncoder().encodeToString(salt)
        val hashB64 = Base64.getEncoder().encodeToString(derived)
        return saltB64 to hashB64
    }

    fun verifyPin(candidatePin: String, saltBase64: String?, expectedHashBase64: String?): Boolean {
        if (saltBase64.isNullOrBlank() || expectedHashBase64.isNullOrBlank()) return false
        if (!PIN_REGEX.matches(candidatePin)) return false
        return runCatching {
            val (_, candidateHashB64) = hashPin(candidatePin, saltBase64)
            val candidateBytes = Base64.getDecoder().decode(candidateHashB64)
            val expectedBytes = Base64.getDecoder().decode(expectedHashBase64)
            MessageDigest.isEqual(candidateBytes, expectedBytes)
        }.getOrDefault(false)
    }
}
