package com.blek.blexsy

import com.blek.blexsy.data.BlexsyAccountRules
import com.blek.blexsy.data.accountConnectionError
import com.blek.blexsy.data.accountErrorMessage
import com.blek.blexsy.data.shouldClearAccountSession
import java.util.concurrent.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.*
import org.junit.Test

class AccountErrorsTest {
    private fun body(reason: String) = buildJsonObject { put("error", reason) }

    @Test fun loginDoesNotRevealAccountExistence() {
        val expected = "Username atau password salah. Periksa kembali, atau daftar jika belum punya akun."
        assertEquals(expected, accountErrorMessage(401, body("invalid credentials"), isLogin = true))
        assertEquals(expected, accountErrorMessage(404, body("user not found"), isLogin = true))
        assertEquals("Username sudah dipakai. Pilih username lain.", accountErrorMessage(409, body("username already exists")))
    }

    @Test fun wrongConfirmationPasswordDoesNotLogUserOut() {
        assertFalse(shouldClearAccountSession(401, body("invalid credentials")))
        assertTrue(shouldClearAccountSession(401, body("invalid or expired session")))
        assertFalse(shouldClearAccountSession(502, body("account service unavailable")))
        assertEquals("Password salah. Periksa kembali password Anda.", accountErrorMessage(401, body("invalid credentials")))
    }

    @Test fun handlesRateLimitsOutagesAndMalformedErrorBodies() {
        assertTrue(accountErrorMessage(429, body("too many device sessions")).contains("Batas perangkat"))
        assertTrue(accountErrorMessage(429, body("too many authentication attempts; retry in one minute")).contains("Terlalu banyak percobaan"))
        for (raw in listOf("{}", """{"error":{}}""", """{"error":null}""", """{"error":"private upstream details"}""")) {
            assertEquals("Layanan akun sedang bermasalah. Coba lagi nanti.", accountErrorMessage(502, Json.parseToJsonElement(raw).jsonObject))
        }
        assertTrue(accountErrorMessage(504, body("")).contains("terlalu lama"))
        assertFalse(accountConnectionError(Exception("private connection details")).message!!.contains("private"))
    }

    @Test(expected = CancellationException::class)
    fun cancellationIsNotConvertedToNetworkFailure() {
        accountConnectionError(CancellationException())
    }

    @Test fun loginAllowsExistingShorterPasswordsWithoutWeakeningRegistration() {
        assertTrue(BlexsyAccountRules.validateAuthInput("valid_user", "12345678", "Phone", isLogin = true).isSuccess)
        assertTrue(BlexsyAccountRules.validateAuthInput("valid_user", "12345678", "Phone").isFailure)
        assertTrue(BlexsyAccountRules.validateAuthInput("valid_user", "", "Phone", isLogin = true).isFailure)
        assertTrue(BlexsyAccountRules.validateAuthInput("valid_user", "a".repeat(129), "Phone", isLogin = true).isFailure)
    }
}
