package com.blek.blexsy.data

import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

data class AppUpdateInfo(
    val currentVersion: String,
    val latestVersion: String,
    val hasUpdate: Boolean,
    val releaseName: String,
    val releaseUrl: String,
    val downloadUrl: String,
    val notes: String,
    val publishedAt: String
)

/**
 * Checks GitHub Releases latest tag for ariblekk/blexsy-music.
 * ponytail: opens validated APK/release URL in browser; add in-app PackageInstaller flow if auto-install is requested.
 */
object AppUpdateChecker {
    const val RELEASES_API_URL = "https://api.github.com/repos/ariblekk/blexsy-music/releases/latest"
    const val RELEASES_PAGE_URL = "https://github.com/ariblekk/blexsy-music/releases"
    private const val REPO_URL_PREFIX = "https://github.com/ariblekk/blexsy-music/"

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    private val client by lazy { HttpClient(CIO) }

    private fun parseSemverTag(raw: String): Pair<List<Long>, String>? {
        val trimmed = raw.trim().trimStart('v', 'V')
        if (trimmed.isEmpty()) return null
        val withoutBuild = trimmed.substringBefore('+')
        val dashIdx = withoutBuild.indexOf('-')
        val core = if (dashIdx >= 0) withoutBuild.substring(0, dashIdx) else withoutBuild
        val pre = if (dashIdx >= 0) withoutBuild.substring(dashIdx + 1).trim().lowercase() else ""
        val parts = core.split('.').map { it.toLongOrNull() ?: return null }
        if (parts.isEmpty()) return null
        return parts to pre
    }

    fun isNewerVersion(current: String, latest: String): Boolean {
        val cur = parseSemverTag(current) ?: return false
        val lat = parseSemverTag(latest) ?: return false
        val len = maxOf(cur.first.size, lat.first.size)
        for (i in 0 until len) {
            val c = cur.first.getOrElse(i) { 0L }
            val l = lat.first.getOrElse(i) { 0L }
            if (l != c) return l > c
        }
        return when {
            cur.second.isNotEmpty() && lat.second.isEmpty() -> true
            cur.second.isEmpty() && lat.second.isNotEmpty() -> false
            cur.second.isEmpty() && lat.second.isEmpty() -> false
            else -> lat.second > cur.second
        }
    }

    fun validateGithubReleaseUrl(raw: String?): String? {
        val clean = raw?.trim().orEmpty()
        if (clean != RELEASES_PAGE_URL && !clean.startsWith(REPO_URL_PREFIX)) return null
        if (clean.any { it.isWhitespace() || it.isISOControl() || it in "\"'<>|&;" }) return null
        return clean
    }

    fun parseGithubRelease(currentVersion: String, rawJson: String): AppUpdateInfo {
        val root: JsonObject = json.parseToJsonElement(rawJson).jsonObject
        val rawTag = root["tag_name"]?.jsonPrimitive?.content?.trim().orEmpty()
        require(rawTag.isNotEmpty()) { "Tag rilis GitHub tidak ditemukan." }
        val latestVersion = rawTag.trimStart('v', 'V')
        val releaseName = root["name"]?.jsonPrimitive?.content?.trim().takeUnless { it.isNullOrEmpty() } ?: rawTag
        val releaseUrl = validateGithubReleaseUrl(root["html_url"]?.jsonPrimitive?.content) ?: RELEASES_PAGE_URL

        val apkUrl = root["assets"]?.jsonArray?.firstNotNullOfOrNull { el ->
            val obj = el.jsonObject
            val name = obj["name"]?.jsonPrimitive?.content?.lowercase().orEmpty()
            if (name.endsWith(".apk")) {
                validateGithubReleaseUrl(obj["browser_download_url"]?.jsonPrimitive?.content)
            } else {
                null
            }
        }
        val downloadUrl = apkUrl ?: releaseUrl
        val notes = root["body"]?.jsonPrimitive?.content?.trim().orEmpty().take(1500)
        val publishedAt = root["published_at"]?.jsonPrimitive?.content.orEmpty()

        return AppUpdateInfo(
            currentVersion = currentVersion,
            latestVersion = latestVersion,
            hasUpdate = isNewerVersion(currentVersion, latestVersion),
            releaseName = releaseName,
            releaseUrl = releaseUrl,
            downloadUrl = downloadUrl,
            notes = notes,
            publishedAt = publishedAt
        )
    }

    suspend fun checkLatestRelease(currentVersion: String): Result<AppUpdateInfo> = withContext(Dispatchers.IO) {
        runCatching {
            val response = client.get(RELEASES_API_URL) {
                header(HttpHeaders.Accept, "application/vnd.github+json")
                header(HttpHeaders.UserAgent, "Blexsy-Android/$currentVersion")
            }
            if (response.status == HttpStatusCode.NotFound) {
                return@runCatching AppUpdateInfo(
                    currentVersion = currentVersion,
                    latestVersion = currentVersion,
                    hasUpdate = false,
                    releaseName = currentVersion,
                    releaseUrl = RELEASES_PAGE_URL,
                    downloadUrl = RELEASES_PAGE_URL,
                    notes = "",
                    publishedAt = ""
                )
            }
            if (response.status.value !in 200..299) {
                error("Gagal mengecek pembaruan (HTTP ${response.status.value}). Coba lagi nanti.")
            }
            parseGithubRelease(currentVersion, response.bodyAsText())
        }
    }
}
