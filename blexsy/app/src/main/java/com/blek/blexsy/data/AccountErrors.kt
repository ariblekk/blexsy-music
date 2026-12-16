package com.blek.blexsy.data

import java.util.concurrent.CancellationException
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

private fun accountErrorReason(body: JsonObject): String =
    (body["error"] as? JsonPrimitive)?.contentOrNull.orEmpty().trim().lowercase()

/** Keep upstream/internal errors out of user-facing messages. Login never reveals user existence. */
internal fun accountErrorMessage(status: Int, body: JsonObject, isLogin: Boolean = false): String {
    val reason = accountErrorReason(body)
    return when {
        status == 408 || status == 504 -> "Server akun terlalu lama merespons. Coba lagi."
        status >= 500 -> "Layanan akun sedang bermasalah. Coba lagi nanti."
        status == 429 && reason == "too many device sessions" ->
            "Batas perangkat tercapai. Keluar dari akun di perangkat lain, lalu coba lagi."
        status == 429 -> "Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi."
        isLogin && (status == 401 || status == 404) ->
            "Username atau password salah. Periksa kembali, atau daftar jika belum punya akun."
        status == 401 && reason == "invalid credentials" -> "Password salah. Periksa kembali password Anda."
        status == 401 -> "Sesi akun sudah berakhir. Silakan masuk kembali."
        status == 403 -> "Akses ditolak. Akun ini tidak memiliki izin untuk tindakan tersebut."
        reason == "username already exists" && status == 409 -> "Username sudah dipakai. Pilih username lain."
        reason == "invalid username" && status == 400 -> "Username harus 3–32 karakter: huruf, angka, atau underscore (_)."
        reason == "password must be 8-128 bytes" && status == 400 -> "Password harus berukuran 8–128 byte."
        reason == "password confirmation mismatch" && status == 400 -> "Konfirmasi password tidak cocok."
        reason == "invalid https url" && status == 400 -> "URL gambar harus menggunakan HTTPS yang valid."
        status == 409 -> "Data akun sudah berubah. Segarkan lalu coba lagi."
        status == 413 -> "Data terlalu besar. Kurangi ukuran data atau file, lalu coba lagi."
        status == 404 -> "Data akun yang diminta tidak ditemukan. Segarkan lalu coba lagi."
        status == 400 || status == 422 -> "Data belum valid. Periksa isian lalu coba lagi."
        else -> "Permintaan akun gagal. Coba lagi nanti."
    }
}

internal fun shouldClearAccountSession(status: Int, body: JsonObject): Boolean =
    status == 401 && accountErrorReason(body) != "invalid credentials"

internal fun accountConnectionError(cause: Throwable): Exception {
    if (cause is CancellationException) throw cause
    return Exception("Tidak dapat terhubung ke layanan akun. Periksa koneksi internet lalu coba lagi.")
}
