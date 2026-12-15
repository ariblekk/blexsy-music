package com.blek.blexsy.data

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import com.blek.blexsy.model.AlbumSummary
import com.blek.blexsy.model.ArtistSummary
import com.blek.blexsy.model.Playlist
import com.blek.blexsy.model.Track
import io.ktor.client.HttpClient
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.patch
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.http.encodeURLPathPart
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private const val ACCOUNT_BASE_URL = "https://blexsy.blek.my.id"
private const val ACCOUNT_PREFS_NAME = "blexsy_account_prefs"
private const val KEY_ACCOUNT_SESSION = "blexsy_account_session_v1"
private const val MAX_AVATAR_BYTES = 2 * 1024 * 1024

@Serializable
data class BlexsyAccountSession(
    val token: String,
    val deviceId: String,
    val deviceName: String,
    val expiresAt: Long = 0L,
    val userId: String = "",
    val username: String,
    val name: String = "",
    val avatarUrl: String? = null,
    val avatarSeed: String? = null,
    val createdAt: Long = 0L
) {
    val displayName: String
        get() = name.trim().ifEmpty { username }
}

data class BlexsyAccountDevice(
    val id: String,
    val name: String,
    val lastSeen: Long,
    val online: Boolean,
    val platform: String = ""
) {
    // ponytail: legacy devices use name hints; prefer server platform/user-agent when available.
    val isMobile: Boolean
        get() = Regex("\\b(android|iphone|ipad|ios|mobile|pixel|galaxy|samsung|xiaomi|redmi|poco|oppo|vivo|realme|oneplus|huawei|honor)\\b", RegexOption.IGNORE_CASE)
            .containsMatchIn(platform.ifBlank { name })
}

data class BlexsyAccountTopTrack(
    val track: Track,
    val playCount: Int,
    val lastPlayed: Long
)

data class BlexsyAccountTopArtist(
    val name: String,
    val playCount: Int
)

data class BlexsyAccountStats(
    val totalPlays: Int,
    val topTracks: List<BlexsyAccountTopTrack>,
    val topArtists: List<BlexsyAccountTopArtist>
)

data class BlexsyAccountSyncSummary(
    val playlistsCount: Int,
    val historyCount: Int,
    val favoritesCount: Int,
    val albumsCount: Int,
    val artistsCount: Int = 0,
    val latestHistoryTrack: Track? = null
)

data class BlexsyAccountPlayerState(
    val track: Track,
    val youtubeId: String,
    val positionMs: Long,
    val playing: Boolean,
    val queue: List<Track>,
    val volume: Double? = null,
    val shuffle: Boolean? = null,
    val repeat: String? = null,
    val transport: Boolean = false,
    val selection: Boolean = false,
    val remoteQueue: Boolean = false,
    val remoteRadio: Boolean = false,
    val radioEnabled: Boolean = false,
    val radioSeed: Track? = null
)

data class BlexsyAccountPlayerSnapshot(
    val deviceId: String?,
    val revision: Long,
    val state: BlexsyAccountPlayerState?,
    val updatedAt: Long,
    val serverTime: Long,
    val conflict: Boolean = false
)

data class BlexsyAccountSseEvent(
    val event: String,
    val player: BlexsyAccountPlayerSnapshot? = null,
    val isAccountMutation: Boolean = false
)

enum class RemotePlaybackAction {
    PAUSE_YIELD,
    TAKEOVER_PLAY,
    NONE
}

/**
 * Pure validation, snapshot serialization, and playback handoff helpers for the spotifree-rs
 * account API (unit-testable without an Android runtime).
 */
object BlexsyAccountRules {
    private val usernameRegex = Regex("^[A-Za-z0-9_]{3,32}$")
    private val spotifyIdRegex = Regex("^[A-Za-z0-9]{22}$")
    private val youtubeVideoIdRegex = Regex("^[A-Za-z0-9_-]{11}$")

    fun truncateUtf8Bytes(input: String, maxBytes: Int): String {
        if (input.toByteArray(Charsets.UTF_8).size <= maxBytes) return input
        val sb = StringBuilder()
        var used = 0
        var i = 0
        while (i < input.length) {
            val cp = input.codePointAt(i)
            val ch = String(Character.toChars(cp))
            val len = ch.toByteArray(Charsets.UTF_8).size
            if (used + len > maxBytes) break
            sb.append(ch)
            used += len
            i += Character.charCount(cp)
        }
        return sb.toString()
    }

    fun validateAuthInput(
        username: String,
        password: String,
        deviceName: String,
        fallbackDeviceName: String = "Blexsy Android"
    ): Result<Triple<String, String, String>> {
        val u = username.trim()
        if (!usernameRegex.matches(u)) {
            return Result.failure(
                IllegalArgumentException("Username harus 3–32 karakter (huruf ASCII, angka, atau underscore _).")
            )
        }
        val pwBytes = password.toByteArray(Charsets.UTF_8).size
        if (pwBytes < 12 || pwBytes > 128) {
            return Result.failure(
                IllegalArgumentException("Password harus 12–128 karakter.")
            )
        }
        val rawDev = deviceName.trim().ifEmpty { fallbackDeviceName }
        val dev = truncateUtf8Bytes(rawDev, 80)
        if (dev.isEmpty()) {
            return Result.failure(IllegalArgumentException("Nama perangkat tidak boleh kosong."))
        }
        return Result.success(Triple(u, password, dev))
    }

    fun validateDisplayName(raw: String): Result<String> {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) {
            return Result.failure(IllegalArgumentException("Nama tampilan tidak boleh kosong."))
        }
        if (trimmed.any { it.isISOControl() }) {
            return Result.failure(
                IllegalArgumentException("Nama tampilan tidak boleh mengandung karakter kontrol.")
            )
        }
        if (trimmed.toByteArray(Charsets.UTF_8).size > 100) {
            return Result.failure(
                IllegalArgumentException("Nama tampilan maksimal 100 byte UTF-8.")
            )
        }
        return Result.success(trimmed)
    }

    fun detectAvatarMime(bytes: ByteArray): Result<String> {
        if (bytes.isEmpty() || bytes.size > MAX_AVATAR_BYTES) {
            return Result.failure(IllegalArgumentException("Ukuran avatar harus di bawah 2 MiB."))
        }
        if (bytes.size >= 8 &&
            bytes[0] == 0x89.toByte() &&
            bytes[1] == 0x50.toByte() &&
            bytes[2] == 0x4E.toByte() &&
            bytes[3] == 0x47.toByte()
        ) {
            return Result.success("image/png")
        }
        if (bytes.size >= 3 &&
            bytes[0] == 0xFF.toByte() &&
            bytes[1] == 0xD8.toByte() &&
            bytes[2] == 0xFF.toByte()
        ) {
            return Result.success("image/jpeg")
        }
        if (bytes.size >= 12 &&
            bytes[0] == 'R'.code.toByte() &&
            bytes[1] == 'I'.code.toByte() &&
            bytes[2] == 'F'.code.toByte() &&
            bytes[3] == 'F'.code.toByte() &&
            bytes[8] == 'W'.code.toByte() &&
            bytes[9] == 'E'.code.toByte() &&
            bytes[10] == 'B'.code.toByte() &&
            bytes[11] == 'P'.code.toByte()
        ) {
            return Result.success("image/webp")
        }
        return Result.failure(IllegalArgumentException("Format avatar harus PNG, JPEG, atau WebP."))
    }

    fun resolveAvatarUrl(session: BlexsyAccountSession?, fallbackName: String): String {
        val custom = session?.avatarUrl?.trim()
        if (!custom.isNullOrEmpty() && custom.startsWith("https://")) {
            return custom
        }
        val seed = session?.avatarSeed?.trim()?.takeIf { it.isNotEmpty() }
            ?: session?.displayName?.trim()?.takeIf { it.isNotEmpty() }
            ?: fallbackName.trim().ifEmpty { "Blexsy" }
        val encoded = URLEncoder.encode(seed, "UTF-8").replace("+", "%20")
        return "https://api.dicebear.com/10.x/bottts-neutral/png?seed=$encoded"
    }

    fun isSpotifyTrackId(id: String): Boolean = spotifyIdRegex.matches(id)

    fun isSpotifyAlbumId(id: String): Boolean = spotifyIdRegex.matches(id)

    fun isYoutubeVideoId(id: String): Boolean = youtubeVideoIdRegex.matches(id)

    fun detectTrackSource(id: String): String? = when {
        isSpotifyTrackId(id) -> "spotify"
        isYoutubeVideoId(id) -> "youtube"
        else -> null
    }

    fun isCloudPlaylistId(id: String): Boolean =
        id.isNotBlank() && !id.startsWith("pl-") && !id.startsWith("sp-") && id != "liked-songs" && id != "favorites"

    fun sanitizeEventId(raw: String, nowMs: Long = System.currentTimeMillis()): String {
        val cleaned = raw.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(64)
        return cleaned.ifEmpty { "play-$nowMs" }
    }

    fun trackToSnapshotJson(track: Track): JsonObject? {
        val (snapshotId, source) = when {
            isSpotifyTrackId(track.id) -> track.id to "spotify"
            isYoutubeVideoId(track.id) -> track.id to "youtube"
            else -> {
                val yt = track.youtubeId?.trim()?.takeIf { isYoutubeVideoId(it) } ?: return null
                yt to "youtube"
            }
        }
        val name = track.displayTitle.trim()
        if (name.isEmpty()) return null
        val artists = track.artist
            .split(",")
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("Unknown Artist") }

        return buildJsonObject {
            put("id", snapshotId)
            if (source == "youtube") put("source", "youtube")
            put("name", name)
            put("artists", buildJsonArray { artists.forEach { add(JsonPrimitive(it)) } })
            val album = track.album.trim()
            if (album.isNotEmpty()) put("album", album)
            val img = track.image?.trim()
            if (!img.isNullOrEmpty() && img.startsWith("https://")) {
                put("image", img)
            }
            val dur = track.durationMs
            if (dur != null && dur > 0L) {
                put("duration_ms", dur)
            }
        }
    }

    fun snapshotJsonToTrack(obj: JsonObject, playedAtIso: String? = null): Track? {
        val id = jsonScalarString(obj["id"])?.trim().orEmpty()
        val title = (obj["name"] ?: obj["title"])?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        if (id.isEmpty() || title.isEmpty()) return null

        val source = obj["source"]?.jsonPrimitive?.contentOrNull?.trim()?.lowercase()
        val youtubeId = if (source == "youtube" || isYoutubeVideoId(id)) id else null

        val artist = when (val rawArtists = obj["artists"]) {
            is JsonArray -> rawArtists.mapNotNull { el ->
                when (el) {
                    is JsonPrimitive -> el.contentOrNull?.trim()
                    is JsonObject -> el["name"]?.jsonPrimitive?.contentOrNull?.trim()
                    else -> null
                }?.takeIf { it.isNotEmpty() }
            }.joinToString(", ").ifEmpty { "Unknown Artist" }
            else -> obj["artist"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty().ifEmpty { "Unknown Artist" }
        }

        return Track(
            id = id,
            title = title,
            artist = artist,
            album = obj["album"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            durationMs = obj["duration_ms"]?.jsonPrimitive?.longOrNull,
            image = obj["image"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() },
            youtubeId = youtubeId,
            playedAt = playedAtIso,
            isPlayable = true
        )
    }

    fun albumToSnapshotJson(album: AlbumSummary): JsonObject? {
        if (!isSpotifyAlbumId(album.id)) return null
        val name = album.name.trim()
        if (name.isEmpty()) return null
        val artists = album.artist.orEmpty()
            .split(",")
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .ifEmpty { listOf("Unknown Artist") }
        return buildJsonObject {
            put("id", album.id)
            put("name", name)
            put("artists", buildJsonArray { artists.forEach { add(JsonPrimitive(it)) } })
            val img = album.image?.trim()
            if (!img.isNullOrEmpty() && img.startsWith("https://")) {
                put("image", img)
            }
            val yr = album.year?.trim()
            if (!yr.isNullOrEmpty()) {
                put("release_date", yr)
            }
        }
    }

    fun snapshotJsonToAlbum(obj: JsonObject): AlbumSummary? {
        val id = jsonScalarString(obj["id"])?.trim().orEmpty()
        val name = obj["name"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        if (id.isEmpty() || name.isEmpty()) return null
        val artist = (obj["artists"] as? JsonArray)?.mapNotNull { el ->
            when (el) {
                is JsonPrimitive -> el.contentOrNull?.trim()
                is JsonObject -> el["name"]?.jsonPrimitive?.contentOrNull?.trim()
                else -> null
            }?.takeIf { it.isNotEmpty() }
        }?.joinToString(", ")?.takeIf { it.isNotEmpty() }
            ?: obj["artist"]?.jsonPrimitive?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }
        return AlbumSummary(
            id = id,
            name = name,
            artist = artist,
            image = obj["image"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() },
            year = (obj["release_date"] ?: obj["year"])?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() },
            type = obj["type"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: "ALBUM"
        )
    }

    fun isSpotifyArtistId(id: String): Boolean = spotifyIdRegex.matches(id)

    fun artistToSnapshotJson(artist: ArtistSummary): JsonObject? {
        if (!isSpotifyArtistId(artist.id)) return null
        val cleaned = artist.name.trim().filter { !it.isISOControl() }
        if (cleaned.isEmpty()) return null
        val name = truncateUtf8Bytes(cleaned, 300)
        return buildJsonObject {
            put("id", artist.id)
            put("name", name)
            val img = artist.image?.trim()
            if (!img.isNullOrEmpty() && img.startsWith("https://") && img.toByteArray(Charsets.UTF_8).size <= 2048) {
                put("image", img)
            } else {
                put("image", JsonNull)
            }
        }
    }

    fun snapshotJsonToArtist(obj: JsonObject): ArtistSummary? {
        val id = jsonScalarString(obj["id"])?.trim().orEmpty()
        val name = obj["name"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        if (id.isEmpty() || name.isEmpty()) return null
        return ArtistSummary(
            id = id,
            name = name,
            image = obj["image"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
        )
    }

    fun parseStats(obj: JsonObject): BlexsyAccountStats {
        val totalPlays = obj["total_plays"]?.jsonPrimitive?.intOrNull ?: 0
        val topTracks = (obj["top_tracks"] as? JsonArray)?.mapNotNull { el ->
            val item = el as? JsonObject ?: return@mapNotNull null
            val trackObj = item["track"] as? JsonObject ?: return@mapNotNull null
            val track = snapshotJsonToTrack(trackObj) ?: return@mapNotNull null
            BlexsyAccountTopTrack(
                track = track,
                playCount = item["play_count"]?.jsonPrimitive?.intOrNull ?: 0,
                lastPlayed = item["last_played"]?.jsonPrimitive?.longOrNull ?: 0L
            )
        }.orEmpty()
        val topArtists = (obj["top_artists"] as? JsonArray)?.mapNotNull { el ->
            val item = el as? JsonObject ?: return@mapNotNull null
            val name = item["name"]?.jsonPrimitive?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() }
                ?: return@mapNotNull null
            BlexsyAccountTopArtist(
                name = name,
                playCount = item["play_count"]?.jsonPrimitive?.intOrNull ?: 0
            )
        }.orEmpty()
        return BlexsyAccountStats(
            totalPlays = totalPlays,
            topTracks = topTracks,
            topArtists = topArtists
        )
    }

    fun parsePlayerSnapshot(obj: JsonObject): BlexsyAccountPlayerSnapshot {
        val deviceId = jsonScalarString(obj["device_id"])?.takeIf { it.isNotBlank() }
        val revision = obj["revision"]?.jsonPrimitive?.longOrNull ?: 0L
        val updatedAt = obj["updated_at"]?.jsonPrimitive?.longOrNull ?: 0L
        val serverTime = obj["server_time"]?.jsonPrimitive?.longOrNull ?: 0L

        val stateObj = obj["state"] as? JsonObject
        val state = stateObj?.let { st ->
            val trackObj = st["track"] as? JsonObject ?: return@let null
            val track = snapshotJsonToTrack(trackObj) ?: return@let null
            val youtubeId = st["youtube_id"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val positionMs = st["position_ms"]?.jsonPrimitive?.longOrNull ?: 0L
            val playing = st["playing"]?.jsonPrimitive?.booleanOrNull ?: false
            val queue = (st["queue"] as? JsonArray)
                ?.mapNotNull { (it as? JsonObject)?.let { qObj -> snapshotJsonToTrack(qObj) } }
                ?: emptyList()
            val volume = st["volume"]?.jsonPrimitive?.doubleOrNull
            val shuffle = st["shuffle"]?.jsonPrimitive?.booleanOrNull
            val repeat = st["repeat"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
            BlexsyAccountPlayerState(
                track = track,
                youtubeId = youtubeId,
                positionMs = positionMs,
                playing = playing,
                queue = queue,
                volume = volume,
                shuffle = shuffle,
                repeat = repeat,
                transport = st["transport"]?.jsonPrimitive?.booleanOrNull == true,
                remoteQueue = st["remote_queue"]?.jsonPrimitive?.booleanOrNull == true,
                remoteRadio = st["remote_radio"]?.jsonPrimitive?.booleanOrNull == true,
                radioEnabled = st["radio_enabled"]?.jsonPrimitive?.booleanOrNull == true,
                radioSeed = (st["radio_seed"] as? JsonObject)?.let { snapshotJsonToTrack(it) },
                selection = st["selection"]?.jsonPrimitive?.booleanOrNull == true
            )
        }

        return BlexsyAccountPlayerSnapshot(
            deviceId = deviceId,
            revision = revision,
            state = state,
            updatedAt = updatedAt,
            serverTime = serverTime,
            conflict = false
        )
    }

    fun computeSyncedPositionMs(
        snapshot: BlexsyAccountPlayerSnapshot?,
        nowUnixSecs: Long = System.currentTimeMillis() / 1000L
    ): Long {
        val st = snapshot?.state ?: return 0L
        var pos = maxOf(0L, st.positionMs)
        if (st.playing && snapshot.updatedAt > 0L) {
            val ref = if (snapshot.serverTime > 0L) snapshot.serverTime else nowUnixSecs
            pos += maxOf(0L, ref - snapshot.updatedAt) * 1000L
        }
        val dur = st.track.durationMs
        return if (dur != null && dur > 0L) minOf(pos, dur) else pos
    }

    fun formatRelativeUnixTime(
        unixSecs: Long,
        nowUnixSecs: Long = System.currentTimeMillis() / 1000L
    ): String {
        if (unixSecs <= 0L) return "Tidak diketahui"
        val diff = maxOf(0L, nowUnixSecs - unixSecs)
        return when {
            diff < 60 -> "Baru saja"
            diff < 3600 -> "${diff / 60} menit lalu"
            diff < 86400 -> "${diff / 3600} jam lalu"
            else -> "${diff / 86400} hari lalu"
        }
    }

    fun decideRemotePlaybackAction(
        myDeviceId: String,
        isLocallyPlaying: Boolean,
        prevSnapshot: BlexsyAccountPlayerSnapshot?,
        nextSnapshot: BlexsyAccountPlayerSnapshot?,
        lastPushedRevision: Long
    ): RemotePlaybackAction {
        if (myDeviceId.isBlank() || nextSnapshot == null) return RemotePlaybackAction.NONE
        if (prevSnapshot != null && nextSnapshot.revision < prevSnapshot.revision) return RemotePlaybackAction.NONE
        if (
            isLocallyPlaying &&
            !nextSnapshot.deviceId.isNullOrBlank() &&
            nextSnapshot.deviceId != myDeviceId
        ) {
            return RemotePlaybackAction.PAUSE_YIELD
        }
        if (nextSnapshot.state == null || nextSnapshot.revision <= lastPushedRevision) return RemotePlaybackAction.NONE
        if (
            !isLocallyPlaying &&
            prevSnapshot != null &&
            nextSnapshot.revision > prevSnapshot.revision &&
            nextSnapshot.deviceId == myDeviceId &&
            prevSnapshot.deviceId != myDeviceId &&
            nextSnapshot.state.playing
        ) {
            return RemotePlaybackAction.TAKEOVER_PLAY
        }
        return RemotePlaybackAction.NONE
    }

    internal fun jsonScalarString(el: JsonElement?): String? {
        val prim = el as? JsonPrimitive ?: return null
        if (!prim.isString && prim.content == "null") return null
        return prim.contentOrNull
    }

    internal fun unixSecsToIso(unixSecs: Long?): String? {
        if (unixSecs == null || unixSecs <= 0L) return null
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        return sdf.format(Date(unixSecs * 1000L))
    }
}

/**
 * Local-account client for spotifree-rs (`https://blexsy.blek.my.id/v1/auth` and `/v1/me`).
 * Supports library sync (favorites, albums, playlists, history, stats), live SSE push events
 * (`GET /v1/me/events`), remote playback commands, avatar upload/seed, device management,
 * password change, and permanent account deletion.
 */
object BlexsyAccountManager {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private val http = HttpClient {
        install(ContentNegotiation) {
            json(json)
        }
        install(HttpTimeout) {
            requestTimeoutMillis = 20_000
            connectTimeoutMillis = 15_000
        }
    }

    @Volatile
    private var prefs: SharedPreferences? = null

    @Volatile
    private var initialized = false

    @Volatile
    private var lastKnownRevision: Long = 0L

    @Volatile
    var lastPushedRevision: Long = 0L
        private set

    @Volatile
    private var sseJob: Job? = null

    private val _session = MutableStateFlow<BlexsyAccountSession?>(null)
    val session: StateFlow<BlexsyAccountSession?> = _session.asStateFlow()

    private val _devices = MutableStateFlow<List<BlexsyAccountDevice>>(emptyList())
    val devices: StateFlow<List<BlexsyAccountDevice>> = _devices.asStateFlow()

    private val _stats = MutableStateFlow<BlexsyAccountStats?>(null)
    val stats: StateFlow<BlexsyAccountStats?> = _stats.asStateFlow()

    private val _remotePlayer = MutableStateFlow<BlexsyAccountPlayerSnapshot?>(null)
    val remotePlayer: StateFlow<BlexsyAccountPlayerSnapshot?> = _remotePlayer.asStateFlow()

    private val _sseEvents = MutableSharedFlow<BlexsyAccountSseEvent>(extraBufferCapacity = 32)
    val sseEvents: SharedFlow<BlexsyAccountSseEvent> = _sseEvents.asSharedFlow()

    private val _sessionRevoked = MutableSharedFlow<Unit>(extraBufferCapacity = 4)
    val sessionRevoked: SharedFlow<Unit> = _sessionRevoked.asSharedFlow()

    fun defaultDeviceName(): String {
        val manufacturer = runCatching { Build.MANUFACTURER }.getOrNull()?.trim().orEmpty()
        val model = runCatching { Build.MODEL }.getOrNull()?.trim().orEmpty()
        val label = when {
            model.isNotEmpty() && manufacturer.isNotEmpty() && !model.startsWith(manufacturer, ignoreCase = true) ->
                "$manufacturer $model"
            model.isNotEmpty() -> model
            else -> "Blexsy Android"
        }
        return BlexsyAccountRules.truncateUtf8Bytes(label, 80)
    }

    fun init(context: Context) {
        if (prefs == null) {
            prefs = context.applicationContext.getSharedPreferences(ACCOUNT_PREFS_NAME, Context.MODE_PRIVATE)
        }
        if (initialized) return
        initialized = true

        val raw = prefs?.getString(KEY_ACCOUNT_SESSION, null) ?: return
        val restored = runCatching { json.decodeFromString<BlexsyAccountSession>(raw) }.getOrNull()
        if (restored != null && restored.token.isNotBlank()) {
            _session.value = restored
            startSseLoop(restored.token)
            scope.launch { refreshMe() }
        }
    }

    private fun saveSession(sess: BlexsyAccountSession) {
        _session.value = sess
        prefs?.edit()?.putString(KEY_ACCOUNT_SESSION, json.encodeToString(sess))?.apply()
    }

    private fun clearSessionLocal() {
        stopSseLoop()
        _session.value = null
        _devices.value = emptyList()
        _stats.value = null
        _remotePlayer.value = null
        lastKnownRevision = 0L
        lastPushedRevision = 0L
        lastSsePlayerRevision = null
        prefs?.edit()?.remove(KEY_ACCOUNT_SESSION)?.apply()
    }

    private fun stopSseLoop() {
        sseJob?.cancel()
        sseJob = null
    }

    /**
     * Streams live SSE frames from `GET /v1/me/events` (`sync`, `change`, `heartbeat`, `revoked`)
     * using stdlib HttpURLConnection so every frame is processed line-by-line with clean cancellation.
     */
    private fun startSseLoop(token: String) {
        stopSseLoop()
        sseJob = scope.launch {
            var backoffMs = 2_000L
            while (isActive && _session.value?.token == token) {
                var conn: HttpURLConnection? = null
                try {
                    val url = URL("$ACCOUNT_BASE_URL/v1/me/events")
                    conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        setRequestProperty("Authorization", "Bearer $token")
                        setRequestProperty("Accept", "text/event-stream")
                        setRequestProperty("User-Agent", "Blexsy/1.0 (Android)")
                        connectTimeout = 15_000
                        readTimeout = 45_000
                    }
                    val code = conn.responseCode
                    if (code == 401) {
                        clearSessionLocal()
                        _sessionRevoked.tryEmit(Unit)
                        break
                    }
                    if (code !in 200..299) {
                        delay(backoffMs)
                        backoffMs = minOf(backoffMs * 2L, 30_000L)
                        continue
                    }

                    backoffMs = 2_000L
                    BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { reader ->
                        var eventName = ""
                        val dataLines = mutableListOf<String>()
                        while (isActive && _session.value?.token == token) {
                            val line = reader.readLine() ?: break
                            when {
                                line.isEmpty() -> {
                                    if (eventName.isNotEmpty() || dataLines.isNotEmpty()) {
                                        val evType = eventName.ifEmpty { "message" }
                                        val rawData = dataLines.joinToString("\n")
                                        eventName = ""
                                        dataLines.clear()
                                        if (evType == "revoked") {
                                            clearSessionLocal()
                                            _sessionRevoked.tryEmit(Unit)
                                            return@launch
                                        }
                                        if (evType == "retry") {
                                            break
                                        }
                                        if (evType == "sync" || evType == "change") {
                                            handleSsePayload(evType, rawData)
                                        }
                                    }
                                }
                                line.startsWith("event:") -> eventName = line.removePrefix("event:").trim()
                                line.startsWith("data:") -> dataLines.add(line.removePrefix("data:").trim())
                                line.startsWith("retry:") -> {
                                    val ms = line.removePrefix("retry:").trim().toLongOrNull()
                                    if (ms != null && ms in 1_000L..60_000L) backoffMs = ms
                                }
                            }
                        }
                    }
                } catch (_: Exception) {
                    // Network hiccup or socket read timeout -> reconnect with backoff
                } finally {
                    runCatching { conn?.disconnect() }
                }
                if (isActive && _session.value?.token == token) {
                    delay(backoffMs)
                    backoffMs = minOf(backoffMs * 2L, 30_000L)
                }
            }
        }
    }

    @Volatile
    private var lastMeRefreshAtMs: Long = 0L
    @Volatile
    private var lastSsePlayerRevision: Long? = null

    private fun handleSsePayload(eventType: String, rawData: String) {
        val obj = parseJsonObject(rawData)
        val playerObj = obj["player"] as? JsonObject
        val player = playerObj?.let { BlexsyAccountRules.parsePlayerSnapshot(it) }
        val prevRev = lastSsePlayerRevision
        val isPlayerRevChange = player != null && prevRev != null && player.revision != prevRev
        if (player != null && player.revision < lastKnownRevision) return
        if (player != null) {
            lastSsePlayerRevision = player.revision
            lastKnownRevision = player.revision
            _remotePlayer.value = player
        }
        val isAccountMutation = eventType == "change" && !isPlayerRevChange
        _sseEvents.tryEmit(
            BlexsyAccountSseEvent(
                event = eventType,
                player = player,
                isAccountMutation = isAccountMutation
            )
        )
        val now = System.currentTimeMillis()
        if (isAccountMutation && now - lastMeRefreshAtMs >= 2_500L) {
            lastMeRefreshAtMs = now
            scope.launch { refreshMe() }
        }
    }

    private fun parseJsonObject(text: String): JsonObject =
        runCatching { json.parseToJsonElement(text).jsonObject }.getOrElse { buildJsonObject {} }

    private fun errorMessage(status: HttpStatusCode, obj: JsonObject): String {
        val msg = obj["error"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
        return if (msg != null) "$msg (HTTP ${status.value})" else "Permintaan gagal (HTTP ${status.value})"
    }

    private suspend fun handleStatus(resp: HttpResponse): Pair<HttpStatusCode, JsonObject> {
        val text = runCatching { resp.bodyAsText() }.getOrDefault("")
        val obj = parseJsonObject(text)
        if (resp.status == HttpStatusCode.Unauthorized) {
            clearSessionLocal()
        }
        return resp.status to obj
    }

    private fun applyMeObject(base: BlexsyAccountSession, meObj: JsonObject): BlexsyAccountSession {
        val userId = BlexsyAccountRules.jsonScalarString(meObj["id"])?.takeIf { it.isNotBlank() } ?: base.userId
        val username = meObj["username"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: base.username
        val name = meObj["name"]?.jsonPrimitive?.contentOrNull?.trim()?.takeIf { it.isNotEmpty() } ?: username
        val avatarUrl = BlexsyAccountRules.jsonScalarString(meObj["avatar_url"])?.takeIf { it.isNotBlank() }
        val avatarSeed = BlexsyAccountRules.jsonScalarString(meObj["avatar_seed"])?.takeIf { it.isNotBlank() }
        val createdAt = meObj["created_at"]?.jsonPrimitive?.longOrNull ?: base.createdAt
        return base.copy(
            userId = userId,
            username = username,
            name = name,
            avatarUrl = avatarUrl,
            avatarSeed = avatarSeed,
            createdAt = createdAt
        )
    }

    suspend fun register(
        username: String,
        password: String,
        deviceName: String,
        displayName: String? = null
    ): Result<BlexsyAccountSession> {
        val validated = BlexsyAccountRules.validateAuthInput(username, password, deviceName, defaultDeviceName())
            .getOrElse { return Result.failure(it) }
        val (u, p, d) = validated

        val cleanDisplayName = displayName?.trim()?.takeIf { it.isNotEmpty() }?.let { raw ->
            BlexsyAccountRules.validateDisplayName(raw).getOrElse { return Result.failure(it) }
        }

        val body = buildJsonObject {
            put("username", u)
            put("password", p)
            put("device_name", d)
            if (cleanDisplayName != null) put("name", cleanDisplayName)
        }

        val regResp = runCatching {
            http.post("$ACCOUNT_BASE_URL/v1/auth/register") {
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
        }.getOrElse { return Result.failure(Exception("Gagal terhubung ke server akun: ${it.message}")) }

        val (status, obj) = handleStatus(regResp)
        if (!status.isSuccess()) {
            return Result.failure(Exception(errorMessage(status, obj)))
        }
        return login(u, p, d)
    }

    suspend fun login(
        username: String,
        password: String,
        deviceName: String
    ): Result<BlexsyAccountSession> {
        val validated = BlexsyAccountRules.validateAuthInput(username, password, deviceName, defaultDeviceName())
            .getOrElse { return Result.failure(it) }
        val (u, p, d) = validated

        val body = buildJsonObject {
            put("username", u)
            put("password", p)
            put("device_name", d)
        }

        val loginResp = runCatching {
            http.post("$ACCOUNT_BASE_URL/v1/auth/login") {
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
        }.getOrElse { return Result.failure(Exception("Gagal terhubung ke server akun: ${it.message}")) }

        val (status, obj) = handleStatus(loginResp)
        if (!status.isSuccess()) {
            return Result.failure(Exception(errorMessage(status, obj)))
        }

        val token = obj["token"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
            ?: return Result.failure(Exception("Server tidak mengembalikan token sesi."))
        val deviceId = BlexsyAccountRules.jsonScalarString(obj["device_id"]).orEmpty()
        val expiresAt = obj["expires_at"]?.jsonPrimitive?.longOrNull ?: 0L

        var sess = BlexsyAccountSession(
            token = token,
            deviceId = deviceId,
            deviceName = d,
            expiresAt = expiresAt,
            username = u,
            name = u
        )

        runCatching {
            val meResp = http.get("$ACCOUNT_BASE_URL/v1/me") {
                header(HttpHeaders.Authorization, "Bearer $token")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
            if (meResp.status.isSuccess()) {
                sess = applyMeObject(sess, parseJsonObject(meResp.bodyAsText()))
            }
        }

        saveSession(sess)
        startSseLoop(token)
        return Result.success(sess)
    }

    suspend fun refreshMe(): BlexsyAccountSession? {
        val current = _session.value ?: return null
        val resp = runCatching {
            http.get("$ACCOUNT_BASE_URL/v1/me") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
        }.getOrNull() ?: return current

        val (status, obj) = handleStatus(resp)
        if (status == HttpStatusCode.Unauthorized) return null
        if (!status.isSuccess()) return current

        val updated = applyMeObject(current, obj)
        if (updated != current) {
            saveSession(updated)
        }
        return updated
    }

    suspend fun updateDisplayName(newName: String): Result<BlexsyAccountSession> =
        updateProfile(name = newName)

    suspend fun updateProfile(
        name: String? = null,
        avatarUrl: String? = null,
        clearAvatarUrl: Boolean = false,
        avatarSeed: String? = null,
        clearAvatarSeed: Boolean = false
    ): Result<BlexsyAccountSession> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        val body = buildJsonObject {
            if (name != null) {
                val clean = BlexsyAccountRules.validateDisplayName(name)
                    .getOrElse { return Result.failure(it) }
                put("name", clean)
            }
            if (clearAvatarUrl) {
                put("avatar_url", JsonNull)
            } else if (avatarUrl != null) {
                val clean = avatarUrl.trim()
                if (clean.isEmpty()) put("avatar_url", JsonNull) else put("avatar_url", clean)
            }
            if (clearAvatarSeed) {
                put("avatar_seed", JsonNull)
            } else if (avatarSeed != null) {
                val clean = avatarSeed.trim()
                if (clean.isEmpty()) put("avatar_seed", JsonNull) else put("avatar_seed", clean)
            }
        }
        if (body.isEmpty()) return Result.success(current)

        val resp = runCatching {
            http.patch("$ACCOUNT_BASE_URL/v1/me") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
        }.getOrElse { return Result.failure(Exception("Gagal memperbarui profil: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (status == HttpStatusCode.Unauthorized) {
            return Result.failure(Exception("Sesi akun telah kedaluwarsa. Silakan masuk kembali."))
        }
        if (!status.isSuccess()) {
            return Result.failure(Exception(errorMessage(status, obj)))
        }
        val updated = applyMeObject(current, obj)
        saveSession(updated)
        return Result.success(updated)
    }

    suspend fun uploadAvatar(bytes: ByteArray): Result<BlexsyAccountSession> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        val mime = BlexsyAccountRules.detectAvatarMime(bytes).getOrElse { return Result.failure(it) }
        val resp = runCatching {
            http.put("$ACCOUNT_BASE_URL/v1/me/avatar") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.parse(mime))
                setBody(bytes)
            }
        }.getOrElse { return Result.failure(Exception("Gagal mengunggah avatar: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) return Result.failure(Exception(errorMessage(status, obj)))
        val updated = applyMeObject(current, obj)
        saveSession(updated)
        return Result.success(updated)
    }

    suspend fun deleteAvatar(): Result<BlexsyAccountSession> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        val resp = runCatching {
            http.delete("$ACCOUNT_BASE_URL/v1/me/avatar") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
        }.getOrElse { return Result.failure(Exception("Gagal menghapus avatar: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) return Result.failure(Exception(errorMessage(status, obj)))
        val updated = current.copy(avatarUrl = null)
        saveSession(updated)
        return Result.success(updated)
    }

    suspend fun changePassword(
        currentPassword: String,
        newPassword: String,
        revokeOtherSessions: Boolean
    ): Result<Unit> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        val pwBytes = newPassword.toByteArray(Charsets.UTF_8).size
        if (pwBytes < 12 || pwBytes > 128) {
            return Result.failure(IllegalArgumentException("Password baru harus 12–128 karakter."))
        }
        val body = buildJsonObject {
            put("current_password", currentPassword)
            put("new_password", newPassword)
            put("revoke_other_sessions", revokeOtherSessions)
        }
        val resp = runCatching {
            http.patch("$ACCOUNT_BASE_URL/v1/me/password") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
        }.getOrElse { return Result.failure(Exception("Gagal mengubah password: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) return Result.failure(Exception(errorMessage(status, obj)))
        if (revokeOtherSessions) refreshDevicesAndPlayer()
        return Result.success(Unit)
    }

    suspend fun deleteAccount(password: String): Result<Unit> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        if (password.isEmpty()) {
            return Result.failure(IllegalArgumentException("Masukkan password untuk konfirmasi."))
        }
        val body = buildJsonObject { put("password", password) }
        val resp = runCatching {
            http.delete("$ACCOUNT_BASE_URL/v1/me") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
        }.getOrElse { return Result.failure(Exception("Gagal menghapus akun: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) return Result.failure(Exception(errorMessage(status, obj)))
        clearSessionLocal()
        return Result.success(Unit)
    }

    suspend fun renameDevice(deviceId: String, newName: String): Result<String> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        val clean = BlexsyAccountRules.truncateUtf8Bytes(newName.trim(), 80)
        if (clean.isEmpty()) return Result.failure(IllegalArgumentException("Nama perangkat tidak boleh kosong."))
        val encoded = deviceId.encodeURLPathPart()
        val resp = runCatching {
            http.patch("$ACCOUNT_BASE_URL/v1/me/devices/$encoded") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(buildJsonObject { put("name", clean) }.toString())
            }
        }.getOrElse { return Result.failure(Exception("Gagal mengubah nama perangkat: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) return Result.failure(Exception(errorMessage(status, obj)))
        val resolved = obj["name"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: clean
        if (deviceId == current.deviceId) {
            saveSession(current.copy(deviceName = resolved))
        }
        refreshDevicesAndPlayer()
        return Result.success(resolved)
    }

    suspend fun revokeDevice(deviceId: String): Result<Unit> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        val encoded = deviceId.encodeURLPathPart()
        val resp = runCatching {
            http.delete("$ACCOUNT_BASE_URL/v1/me/devices/$encoded") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
        }.getOrElse { return Result.failure(Exception("Gagal mencabut perangkat: ${it.message}")) }

        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) return Result.failure(Exception(errorMessage(status, obj)))
        if (deviceId == current.deviceId) {
            clearSessionLocal()
        } else {
            refreshDevicesAndPlayer()
        }
        return Result.success(Unit)
    }

    fun logout() {
        val token = _session.value?.token
        clearSessionLocal()
        if (!token.isNullOrBlank()) {
            scope.launch {
                runCatching {
                    http.post("$ACCOUNT_BASE_URL/v1/auth/logout") {
                        header(HttpHeaders.Authorization, "Bearer $token")
                        header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    }
                }
            }
        }
    }

    suspend fun refreshStats(): BlexsyAccountStats? {
        val current = _session.value ?: return null
        return runCatching {
            val resp = http.get("$ACCOUNT_BASE_URL/v1/me/stats?limit=20&offset=0") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
            val (status, obj) = handleStatus(resp)
            if (status.isSuccess()) {
                val parsed = BlexsyAccountRules.parseStats(obj)
                _stats.value = parsed
                parsed
            } else {
                null
            }
        }.getOrNull()
    }

    suspend fun syncLibrary(library: LibraryRepository): Result<BlexsyAccountSyncSummary> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        return try {
            data class PlSummary(val id: String, val name: String, val desc: String?, val image: String?)
            val summaries = mutableListOf<PlSummary>()
            var offset = 0
            val limit = 100
            while (true) {
                val resp = http.get("$ACCOUNT_BASE_URL/v1/me/playlists?limit=$limit&offset=$offset") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                }
                val (status, obj) = handleStatus(resp)
                if (status == HttpStatusCode.Unauthorized) {
                    return Result.failure(Exception("Sesi akun telah kedaluwarsa. Silakan masuk kembali."))
                }
                if (!status.isSuccess()) {
                    return Result.failure(Exception(errorMessage(status, obj)))
                }
                val items = obj["items"] as? JsonArray ?: break
                for (el in items) {
                    val itemObj = el as? JsonObject ?: continue
                    val id = BlexsyAccountRules.jsonScalarString(itemObj["id"]).orEmpty()
                    val name = itemObj["name"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val desc = itemObj["description"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                    val image = itemObj["image"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                    if (id.isNotEmpty() && name.isNotEmpty()) {
                        summaries.add(PlSummary(id, name, desc, image))
                    }
                }
                if (items.size < limit || offset >= 1000) break
                offset += items.size
            }

            val cloudPlaylists = summaries.map { summary ->
                val tracks = mutableListOf<Track>()
                var plDesc = summary.desc
                var plImage = summary.image
                var plOffset = 0
                while (true) {
                    val encodedId = summary.id.encodeURLPathPart()
                    val resp = http.get("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedId?limit=$limit&offset=$plOffset") {
                        header(HttpHeaders.Authorization, "Bearer ${current.token}")
                        header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    }
                    val (status, obj) = handleStatus(resp)
                    if (!status.isSuccess()) break
                    if (plOffset == 0) {
                        val plObj = obj["playlist"] as? JsonObject
                        plObj?.get("description")?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                            ?.let { plDesc = it }
                        plObj?.get("image")?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                            ?.let { plImage = it }
                    }
                    val items = obj["items"] as? JsonArray ?: break
                    for (el in items) {
                        val trackObj = (el as? JsonObject)?.get("track") as? JsonObject ?: continue
                        BlexsyAccountRules.snapshotJsonToTrack(trackObj)?.let { tracks.add(it) }
                    }
                    if (items.size < limit || plOffset >= 1000) break
                    plOffset += items.size
                }
                Playlist(
                    id = summary.id,
                    name = summary.name,
                    description = plDesc,
                    image = plImage ?: tracks.firstOrNull()?.image,
                    tracks = tracks,
                    updatedAt = System.currentTimeMillis()
                )
            }

            val cloudHistory = mutableListOf<Track>()
            runCatching {
                val resp = http.get("$ACCOUNT_BASE_URL/v1/me/history?limit=40&offset=0") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                }
                val (status, obj) = handleStatus(resp)
                if (status.isSuccess()) {
                    val items = obj["items"] as? JsonArray
                    items?.forEach { el ->
                        val itemObj = el as? JsonObject ?: return@forEach
                        val trackObj = itemObj["track"] as? JsonObject ?: return@forEach
                        val playedAt = BlexsyAccountRules.unixSecsToIso(
                            itemObj["played_at"]?.jsonPrimitive?.longOrNull
                        )
                        BlexsyAccountRules.snapshotJsonToTrack(trackObj, playedAt)?.let { cloudHistory.add(it) }
                    }
                }
            }

            val cloudFavorites = mutableListOf<Track>()
            var favoritesOk = false
            runCatching {
                var favOffset = 0
                var allOk = true
                while (true) {
                    val resp = http.get("$ACCOUNT_BASE_URL/v1/me/tracks?limit=100&offset=$favOffset") {
                        header(HttpHeaders.Authorization, "Bearer ${current.token}")
                        header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    }
                    val (status, obj) = handleStatus(resp)
                    if (!status.isSuccess()) {
                        allOk = false
                        break
                    }
                    val items = obj["items"] as? JsonArray ?: break
                    items.forEach { el ->
                        val itemObj = el as? JsonObject ?: return@forEach
                        val trackObj = (itemObj["track"] as? JsonObject) ?: itemObj
                        BlexsyAccountRules.snapshotJsonToTrack(trackObj)?.let { cloudFavorites.add(it) }
                    }
                    if (items.size < 100 || favOffset >= 1000) break
                    favOffset += items.size
                }
                favoritesOk = allOk
            }

            val cloudAlbums = mutableListOf<AlbumSummary>()
            var albumsOk = false
            runCatching {
                var albOffset = 0
                var allOk = true
                while (true) {
                    val resp = http.get("$ACCOUNT_BASE_URL/v1/me/albums?limit=100&offset=$albOffset") {
                        header(HttpHeaders.Authorization, "Bearer ${current.token}")
                        header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    }
                    val (status, obj) = handleStatus(resp)
                    if (!status.isSuccess()) {
                        allOk = false
                        break
                    }
                    val items = obj["items"] as? JsonArray ?: break
                    items.forEach { el ->
                        val itemObj = el as? JsonObject ?: return@forEach
                        val albObj = (itemObj["album"] as? JsonObject) ?: itemObj
                        BlexsyAccountRules.snapshotJsonToAlbum(albObj)?.let { cloudAlbums.add(it) }
                    }
                    if (items.size < 100 || albOffset >= 1000) break
                    albOffset += items.size
                }
                albumsOk = allOk
            }

            val cloudArtists = mutableListOf<ArtistSummary>()
            var artistsOk = false
            runCatching {
                var artOffset = 0
                var allOk = true
                while (true) {
                    val resp = http.get("$ACCOUNT_BASE_URL/v1/me/artists?limit=100&offset=$artOffset") {
                        header(HttpHeaders.Authorization, "Bearer ${current.token}")
                        header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    }
                    val (status, obj) = handleStatus(resp)
                    if (!status.isSuccess()) {
                        allOk = false
                        break
                    }
                    val items = obj["items"] as? JsonArray ?: break
                    items.forEach { el ->
                        val itemObj = el as? JsonObject ?: return@forEach
                        val artObj = (itemObj["artist"] as? JsonObject) ?: itemObj
                        BlexsyAccountRules.snapshotJsonToArtist(artObj)?.let { cloudArtists.add(it) }
                    }
                    if (items.size < 100 || artOffset >= 1000) break
                    artOffset += items.size
                }
                artistsOk = allOk
            }

            val cloudStats = refreshStats()
            library.mergeBlexsyAccountSync(
                cloudPlaylists = cloudPlaylists,
                cloudHistory = cloudHistory,
                cloudFavorites = if (favoritesOk) cloudFavorites else null,
                cloudAlbums = if (albumsOk) cloudAlbums else null,
                cloudArtists = if (artistsOk) cloudArtists else null,
                cloudStats = cloudStats
            )
            refreshDevicesAndPlayer()
            Result.success(
                BlexsyAccountSyncSummary(
                    playlistsCount = cloudPlaylists.size,
                    historyCount = cloudHistory.size,
                    favoritesCount = cloudFavorites.size,
                    albumsCount = cloudAlbums.size,
                    artistsCount = cloudArtists.size,
                    latestHistoryTrack = cloudHistory.firstOrNull()
                )
            )
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun refreshPlayerOnly(): BlexsyAccountPlayerSnapshot? {
        val current = _session.value ?: return null
        return runCatching {
            val plResp = http.get("$ACCOUNT_BASE_URL/v1/me/player") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
            val (status, obj) = handleStatus(plResp)
            if (status.isSuccess()) {
                val snap = BlexsyAccountRules.parsePlayerSnapshot(obj)
                if (snap.revision < lastKnownRevision) return@runCatching _remotePlayer.value
                lastKnownRevision = snap.revision
                _remotePlayer.value = snap
                snap
            } else {
                null
            }
        }.getOrNull()
    }

    suspend fun refreshDevicesAndPlayer() {
        val current = _session.value ?: return
        runCatching {
            val devResp = http.get("$ACCOUNT_BASE_URL/v1/me/devices?limit=50&offset=0") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
            }
            val (status, obj) = handleStatus(devResp)
            if (status.isSuccess()) {
                val items = obj["items"] as? JsonArray
                _devices.value = items?.mapNotNull { el ->
                    val itemObj = el as? JsonObject ?: return@mapNotNull null
                    val id = BlexsyAccountRules.jsonScalarString(itemObj["id"])?.takeIf { it.isNotBlank() }
                        ?: return@mapNotNull null
                    BlexsyAccountDevice(
                        id = id,
                        name = itemObj["name"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: "Perangkat",
                        lastSeen = itemObj["last_seen"]?.jsonPrimitive?.longOrNull ?: 0L,
                        online = itemObj["online"]?.jsonPrimitive?.booleanOrNull ?: false,
                        platform = sequenceOf("platform", "user_agent")
                            .mapNotNull { BlexsyAccountRules.jsonScalarString(itemObj[it])?.takeIf(String::isNotBlank) }
                            .firstOrNull().orEmpty()
                    )
                }.orEmpty()
            }
        }
        refreshPlayerOnly()
    }

    suspend fun pushPlayerState(
        track: Track,
        youtubeId: String,
        positionMs: Long,
        playing: Boolean,
        queue: List<Track>,
        volume: Double? = null,
        shuffle: Boolean? = null,
        repeat: String? = null,
        radioSeed: Track? = null
    ): BlexsyAccountPlayerSnapshot? {
        val current = _session.value ?: return null
        val trackSnap = BlexsyAccountRules.trackToSnapshotJson(track) ?: return null
        if (!BlexsyAccountRules.isYoutubeVideoId(youtubeId)) return null

        val queueArray = buildJsonArray {
            queue.asSequence()
                .mapNotNull { BlexsyAccountRules.trackToSnapshotJson(it) }
                .take(100)
                .forEach { add(it) }
        }

        suspend fun putOnce(rev: Long): BlexsyAccountPlayerSnapshot? {
            val body = buildJsonObject {
                put("revision", rev)
                put("state", buildJsonObject {
                    put("track", trackSnap)
                    put("youtube_id", youtubeId)
                    put("position_ms", positionMs.coerceIn(0L, 86_400_000L))
                    put("playing", playing)
                    put("queue", queueArray)
                    if (volume != null) put("volume", volume.coerceIn(0.0, 1.0))
                    if (shuffle != null) put("shuffle", shuffle)
                    if (!repeat.isNullOrBlank()) put("repeat", repeat)
                    put("radio_enabled", radioSeed != null)
                    radioSeed?.let { seed -> BlexsyAccountRules.trackToSnapshotJson(seed)?.let { put("radio_seed", it) } }
                })
            }
            val resp = http.put("$ACCOUNT_BASE_URL/v1/me/player") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
            val (status, obj) = handleStatus(resp)
            if (status == HttpStatusCode.Conflict) {
                val latest = refreshPlayerOnly()
                return latest?.copy(conflict = true)
            }
            if (!status.isSuccess()) return null
            val snap = BlexsyAccountRules.parsePlayerSnapshot(obj)
            if (snap.revision < lastKnownRevision) return _remotePlayer.value?.copy(conflict = true)
            lastKnownRevision = snap.revision
            lastPushedRevision = snap.revision
            _remotePlayer.value = snap
            return snap
        }

        val owner = _remotePlayer.value?.deviceId
        if (owner != null && owner != current.deviceId) return null
        return runCatching { putOnce(lastKnownRevision) }.getOrNull()
    }

    private var ownershipRequests = 0
    val isCheckingPlaybackOwnership: Boolean get() = ownershipRequests > 0

    suspend fun remoteEdit(
        queue: List<Track>? = null,
        radioSeed: Track? = null
    ) {
        val current = _session.value ?: return
        val snap = refreshPlayerOnly() ?: error("Tidak dapat memeriksa perangkat aktif.")
        val target = snap.deviceId ?: return
        if (target == current.deviceId) return
        val body = buildJsonObject {
            put("device_id", target)
            put("revision", snap.revision)
            queue?.let { list ->
                put("queue", JsonArray(list.take(100).mapNotNull { BlexsyAccountRules.trackToSnapshotJson(it) }))
            }
            radioSeed?.let { BlexsyAccountRules.trackToSnapshotJson(it)?.let { snapshot -> put("radio_seed", snapshot) } }
        }
        val resp = http.put("$ACCOUNT_BASE_URL/v1/me/player/remote") {
            header(HttpHeaders.Authorization, "Bearer ${current.token}")
            contentType(ContentType.Application.Json)
            setBody(body.toString())
        }
        val (status, obj) = handleStatus(resp)
        if (!status.isSuccess()) error("Gagal mengubah pemutaran (${status.value}).")
        val updated = BlexsyAccountRules.parsePlayerSnapshot(obj)
        if (updated.revision >= lastKnownRevision) {
            lastKnownRevision = updated.revision
            _remotePlayer.value = updated
        }
    }

    suspend fun setRemotePlaying(snap: BlexsyAccountPlayerSnapshot, playing: Boolean) {
        val current = _session.value ?: error("Belum masuk ke akun.")
        suspend fun send(targetSnap: BlexsyAccountPlayerSnapshot): Pair<HttpStatusCode, JsonObject> {
            val resp = http.put("$ACCOUNT_BASE_URL/v1/me/player/playing") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                contentType(ContentType.Application.Json)
                setBody(buildJsonObject {
                    put("device_id", targetSnap.deviceId)
                    put("revision", targetSnap.revision)
                    put("playing", playing)
                }.toString())
            }
            return handleStatus(resp)
        }
        var (status, obj) = send(snap)
        if (status == HttpStatusCode.Conflict) {
            val fresh = refreshPlayerOnly()
            if (fresh != null && fresh.deviceId != null && fresh.deviceId != current.deviceId) {
                val retried = send(fresh)
                status = retried.first
                obj = retried.second
            } else if (fresh?.deviceId == null) {
                // The owning device went offline and was released: nothing remote to control.
                throw IllegalStateException("Perangkat aktif sudah offline.")
            }
        }
        check(status.isSuccess()) { "Gagal mengubah pemutaran (${status.value})." }
        val updated = BlexsyAccountRules.parsePlayerSnapshot(obj)
        if (updated.revision >= lastKnownRevision) {
            lastKnownRevision = updated.revision
            _remotePlayer.value = updated
        }
    }

    suspend fun sendSelectionIfRemote(track: Track, queue: List<Track>, upcomingOnly: Boolean = false): Boolean {
        val current = _session.value ?: return false
        val snap = refreshPlayerOnly() ?: error("Tidak dapat memeriksa perangkat aktif.")
        val target = snap.deviceId ?: return false
        if (target == current.deviceId) return false
        val upcoming = if (upcomingOnly) {
            queue
        } else {
            val idx = queue.indexOfFirst { it.id == track.id }
            if (idx >= 0) queue.drop(idx + 1) else queue
        }
        val body = buildJsonObject {
            put("device_id", target)
            put("revision", snap.revision)
            put("track", BlexsyAccountRules.trackToSnapshotJson(track) ?: error("Lagu tidak valid"))
            put("queue", JsonArray(upcoming.take(100).mapNotNull(BlexsyAccountRules::trackToSnapshotJson)))
        }
        val resp = http.put("$ACCOUNT_BASE_URL/v1/me/player/selection") {
            header(HttpHeaders.Authorization, "Bearer ${current.token}")
            contentType(ContentType.Application.Json)
            setBody(body.toString())
        }
        val (status, obj) = handleStatus(resp)
        if (status.isSuccess()) {
            val updated = BlexsyAccountRules.parsePlayerSnapshot(obj)
            if (updated.revision >= lastKnownRevision) {
                lastKnownRevision = updated.revision
                _remotePlayer.value = updated
            }
            return true
        }
        // The owning device may have gone offline between the refresh and this request.
        // Re-read the player; if nobody owns playback any more, fall back to local playback.
        val owner = refreshPlayerOnly()?.deviceId
        if (owner == null || owner == current.deviceId) return false
        throw IllegalStateException("Gagal mengirim lagu ke perangkat aktif (${status.value}).")
    }

    suspend fun ensurePlaybackOwnership(): Result<Unit> {
        val current = _session.value ?: return Result.success(Unit)
        ownershipRequests++
        return try {
            runCatching {
                val snap = refreshPlayerOnly() ?: error("Tidak dapat memeriksa perangkat aktif. Coba lagi.")
                kotlinx.coroutines.currentCoroutineContext().ensureActive()
                check(snap.deviceId == null || snap.deviceId == current.deviceId) { "Pilih perangkat lewat Hubungkan ke perangkat." }
                if (snap.deviceId == null) {
                    val transferred = transferPlayback(current.deviceId).getOrThrow()
                    check(transferred.deviceId == current.deviceId && !transferred.conflict) {
                        "Gagal mengambil alih pemutaran. Coba lagi."
                    }
                }
                check(_session.value?.deviceId == current.deviceId && _remotePlayer.value?.deviceId == current.deviceId) {
                    "Pemutaran sudah berpindah perangkat. Coba lagi."
                }
            }
        } finally {
            ownershipRequests--
        }
    }

    suspend fun transferPlayback(targetDeviceId: String): Result<BlexsyAccountPlayerSnapshot> {
        val current = _session.value
            ?: return Result.failure(Exception("Belum masuk ke akun."))
        return runCatching {
            val body = buildJsonObject {
                put("revision", lastKnownRevision)
                put("device_id", targetDeviceId)
            }
            val resp = http.put("$ACCOUNT_BASE_URL/v1/me/player/device") {
                header(HttpHeaders.Authorization, "Bearer ${current.token}")
                header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                contentType(ContentType.Application.Json)
                setBody(body.toString())
            }
            val (status, obj) = handleStatus(resp)
            if (status == HttpStatusCode.Conflict) {
                refreshPlayerOnly()
                val latestRev = lastKnownRevision
                val retryResp = http.put("$ACCOUNT_BASE_URL/v1/me/player/device") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject {
                        put("revision", latestRev)
                        put("device_id", targetDeviceId)
                    }.toString())
                }
                val (retryStatus, retryObj) = handleStatus(retryResp)
                if (!retryStatus.isSuccess()) error(errorMessage(retryStatus, retryObj))
                val snap = BlexsyAccountRules.parsePlayerSnapshot(retryObj)
                check(snap.revision >= lastKnownRevision && snap.deviceId == targetDeviceId) { "Ownership berubah. Coba lagi." }
                lastKnownRevision = snap.revision
                lastPushedRevision = snap.revision
                _remotePlayer.value = snap
                snap
            } else if (!status.isSuccess()) {
                error(errorMessage(status, obj))
            } else {
                val snap = BlexsyAccountRules.parsePlayerSnapshot(obj)
                check(snap.revision >= lastKnownRevision && snap.deviceId == targetDeviceId) { "Ownership berubah. Coba lagi." }
                lastKnownRevision = snap.revision
                lastPushedRevision = snap.revision
                _remotePlayer.value = snap
                snap
            }
        }
    }

    // --- Background write-through helpers for LibraryRepository ---

    fun pushSaveFavoriteAsync(track: Track) {
        val current = _session.value ?: return
        val snap = BlexsyAccountRules.trackToSnapshotJson(track) ?: return
        scope.launch {
            runCatching {
                val resp = http.put("$ACCOUNT_BASE_URL/v1/me/tracks") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("track", snap) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushRemoveFavoriteAsync(trackId: String) {
        val current = _session.value ?: return
        if (BlexsyAccountRules.detectTrackSource(trackId) == null) return
        scope.launch {
            runCatching {
                val resp = http.delete("$ACCOUNT_BASE_URL/v1/me/tracks") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("id", trackId) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushSaveAlbumAsync(album: AlbumSummary) {
        val current = _session.value ?: return
        val snap = BlexsyAccountRules.albumToSnapshotJson(album) ?: return
        scope.launch {
            runCatching {
                val resp = http.put("$ACCOUNT_BASE_URL/v1/me/albums") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("album", snap) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushRemoveAlbumAsync(albumId: String) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isSpotifyAlbumId(albumId)) return
        scope.launch {
            runCatching {
                val resp = http.delete("$ACCOUNT_BASE_URL/v1/me/albums") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("id", albumId) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushSaveArtistAsync(artist: ArtistSummary) {
        val current = _session.value ?: return
        val snap = BlexsyAccountRules.artistToSnapshotJson(artist) ?: return
        scope.launch {
            runCatching {
                val resp = http.put("$ACCOUNT_BASE_URL/v1/me/artists") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("artist", snap) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushRemoveArtistAsync(artistId: String) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isSpotifyArtistId(artistId)) return
        scope.launch {
            runCatching {
                val resp = http.delete("$ACCOUNT_BASE_URL/v1/me/artists") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("id", artistId) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushHistoryAsync(track: Track) {
        val current = _session.value ?: return
        val snap = BlexsyAccountRules.trackToSnapshotJson(track) ?: return
        val playedAt = System.currentTimeMillis() / 1000L
        val eventId = BlexsyAccountRules.sanitizeEventId("${track.id}-$playedAt")
        scope.launch {
            runCatching {
                val resp = http.post("$ACCOUNT_BASE_URL/v1/me/history") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject {
                        put("event_id", eventId)
                        put("track", snap)
                        put("played_at", playedAt)
                    }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushCreatePlaylistAsync(
        name: String,
        tracks: List<Track>,
        description: String? = null,
        image: String? = null,
        onServerPlaylistId: (String) -> Unit
    ) {
        val current = _session.value ?: return
        val trimmed = BlexsyAccountRules.truncateUtf8Bytes(name.trim(), 200)
        if (trimmed.isEmpty()) return
        scope.launch {
            runCatching {
                val body = buildJsonObject {
                    put("name", trimmed)
                    description?.trim()?.takeIf { it.isNotEmpty() }?.let {
                        put("description", BlexsyAccountRules.truncateUtf8Bytes(it, 500))
                    }
                    image?.trim()?.takeIf { it.startsWith("https://") }?.let { put("image", it) }
                }
                val resp = http.post("$ACCOUNT_BASE_URL/v1/me/playlists") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(body.toString())
                }
                val (status, obj) = handleStatus(resp)
                if (!status.isSuccess()) return@runCatching
                val serverId = BlexsyAccountRules.jsonScalarString(obj["id"])?.takeIf { it.isNotBlank() }
                    ?: return@runCatching
                onServerPlaylistId(serverId)
                val encodedId = serverId.encodeURLPathPart()
                tracks.forEach { t ->
                    val snap = BlexsyAccountRules.trackToSnapshotJson(t) ?: return@forEach
                    runCatching {
                        http.post("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedId/tracks") {
                            header(HttpHeaders.Authorization, "Bearer ${current.token}")
                            header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                            contentType(ContentType.Application.Json)
                            setBody(buildJsonObject { put("track", snap) }.toString())
                        }
                    }
                }
            }
        }
    }

    fun pushUpdatePlaylistAsync(
        playlistId: String,
        name: String? = null,
        description: String? = null,
        image: String? = null,
        clearImage: Boolean = false
    ) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isCloudPlaylistId(playlistId)) return
        val body = buildJsonObject {
            name?.trim()?.takeIf { it.isNotEmpty() }?.let {
                put("name", BlexsyAccountRules.truncateUtf8Bytes(it, 200))
            }
            if (description != null) {
                val cleanDesc = BlexsyAccountRules.truncateUtf8Bytes(description.trim(), 500)
                if (cleanDesc.isEmpty()) put("description", JsonNull) else put("description", cleanDesc)
            }
            if (clearImage) {
                put("image", JsonNull)
            } else if (image != null) {
                val cleanImg = image.trim()
                if (cleanImg.isEmpty()) put("image", JsonNull)
                else if (cleanImg.startsWith("https://")) put("image", cleanImg)
            }
        }
        if (body.isEmpty()) return
        scope.launch {
            runCatching {
                val encodedId = playlistId.encodeURLPathPart()
                val resp = http.patch("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedId") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(body.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushReorderPlaylistTracksAsync(
        playlistId: String,
        rangeStart: Int,
        rangeLength: Int,
        insertBefore: Int
    ) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isCloudPlaylistId(playlistId)) return
        scope.launch {
            runCatching {
                val encodedId = playlistId.encodeURLPathPart()
                val resp = http.put("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedId/tracks/reorder") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject {
                        put("range_start", rangeStart)
                        put("range_length", rangeLength)
                        put("insert_before", insertBefore)
                    }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushAddTrackToPlaylistAsync(playlistId: String, track: Track) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isCloudPlaylistId(playlistId)) return
        val snap = BlexsyAccountRules.trackToSnapshotJson(track) ?: return
        scope.launch {
            runCatching {
                val encodedId = playlistId.encodeURLPathPart()
                val resp = http.post("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedId/tracks") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                    contentType(ContentType.Application.Json)
                    setBody(buildJsonObject { put("track", snap) }.toString())
                }
                handleStatus(resp)
            }
        }
    }

    fun pushRemoveTrackFromPlaylistAsync(playlistId: String, trackId: String) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isCloudPlaylistId(playlistId) || BlexsyAccountRules.detectTrackSource(trackId) == null) {
            return
        }
        scope.launch {
            runCatching {
                val encodedPl = playlistId.encodeURLPathPart()
                val encodedTrack = trackId.encodeURLPathPart()
                val resp = http.delete("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedPl/tracks/$encodedTrack") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                }
                handleStatus(resp)
            }
        }
    }

    fun pushDeletePlaylistAsync(playlistId: String) {
        val current = _session.value ?: return
        if (!BlexsyAccountRules.isCloudPlaylistId(playlistId)) return
        scope.launch {
            runCatching {
                val encodedPl = playlistId.encodeURLPathPart()
                val resp = http.delete("$ACCOUNT_BASE_URL/v1/me/playlists/$encodedPl") {
                    header(HttpHeaders.Authorization, "Bearer ${current.token}")
                    header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
                }
                handleStatus(resp)
            }
        }
    }
}
