package com.blek.blexsy.data

import com.blek.blexsy.model.*
import io.ktor.client.*
import io.ktor.client.call.*
import io.ktor.client.plugins.*
import io.ktor.client.plugins.compression.*
import io.ktor.client.plugins.contentnegotiation.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.serialization.kotlinx.json.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

class ApiException(message: String, val statusCode: Int? = null) : Exception(message)

internal fun parseBackendLyrics(payload: JsonObject): LyricsResult {
    val value = payload["lyrics"]
    if (value == null || value is kotlinx.serialization.json.JsonNull) return LyricsResult()
    val lyrics = value.jsonObject
    val kind = lyrics["kind"]?.jsonPrimitive?.contentOrNull
    val source = lyrics["source"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: "spotifree-rs"
    if (kind == "instrumental" || lyrics["instrumental"]?.jsonPrimitive?.booleanOrNull == true) {
        return LyricsResult(source = source)
    }
    require(kind == "synced" || kind == "plain") { "Unknown backend lyrics kind" }
    val raw = if (kind == "synced") lyrics["synced"]?.jsonPrimitive?.contentOrNull else null
    return LyricsResult(
        lyrics = raw?.takeIf { it.isNotBlank() } ?: lyrics["plain"]?.jsonPrimitive?.contentOrNull.orEmpty(),
        source = source
    )
}

private const val TTL_CHART_MS = 24 * 60 * 60_000L // 1 day
/** Spotify refreshes country charts a few times a day and serves them with a 15-minute max-age. */
private const val TTL_SPOTIFY_CHART_MS = 60 * 60_000L // 1 hour
/** Market slug the charts endpoint accepts: `id` for Indonesia, `global` for the world chart. */
private const val CHART_COUNTRY = "id"
private const val TTL_HOME_SECTIONS_MS = 3 * 60 * 60_000L // 3 hours: keep the feed from feeling frozen
private const val HOME_SECTIONS_KEY = "home_sections:active"
private const val TTL_RECENT_MS = 60_000L
private const val TTL_CREDITS_MS = 7 * 24 * 60 * 60_000L
private const val TTL_SUGGEST_MS = 24 * 60 * 60_000L
// Lyrics are fetched fresh so administrator edits appear on the next request.
private val RECENT_SNAPSHOT_LIMITS = listOf(10, 20, 50)
private const val SEARCH_ARTIST_LIMIT = 1

data class SearchResult(
    val tracks: List<Track>,
    val artists: List<ArtistSummary> = emptyList(),
    val playlists: List<GenrePlaylist> = emptyList(),
    /** Opaque token for the next page; null when the result set is exhausted. */
    val continuation: String? = null,
    /**
     * Set when the page could not be fetched at all, as opposed to fetched-and-empty. Callers
     * need the distinction to offer a retry instead of reporting "no results".
     */
    val failed: Boolean = false
)

/**
 * Artists credited by the returned tracks, in result order. Searching a song title surfaces the
 * performer — not every artist whose name happens to contain the query. Ids that cannot open an
 * artist page are dropped, and [artistResults] only supplies the avatar.
 */
internal fun creditedArtists(
    tracks: List<SpotifyTrack>,
    artistResults: List<SpotifyArtist> = emptyList()
): List<ArtistSummary> {
    val images = artistResults.associate { it.id to it.image }
    return tracks
        .flatMap { track ->
            track.artists.mapIndexed { index, name ->
                val id = track.artistIds.getOrNull(index).orEmpty()
                ArtistSummary(id = id, name = name, image = images[id])
            }
        }
        .filter { it.id.isCatalogArtistId() }
        .distinctBy { it.id }
}

/**
 * Catalog facade. Spotify ([SpotifyMetadata]) is the only metadata source: search, albums,
 * artists and playlists all resolve there, and nothing falls back to YouTube data. YouTube is
 * used for audio alone — [InnerTubeService.resolveStreamUrl] at play time. Lyrics use the backend track endpoint; credits keep their existing resolution.
 */
class BlexsyApiClient(
    private val cache: ApiCache? = null
) {
    val json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        isLenient = true
    }

    private val client = HttpClient {
        install(ContentNegotiation) {
            json(json)
        }
        install(ContentEncoding) {
            gzip()
            deflate()
        }
        install(HttpTimeout) {
            requestTimeoutMillis = 20_000
            connectTimeoutMillis = 15_000
        }
        defaultRequest {
            header(HttpHeaders.UserAgent, "Blexsy/1.0 (Android)")
        }
    }

    // ---------------------------------------------------------------------
    // Disk cache: fresh entries are returned without touching the network, and
    // stale entries are used as a fallback when the server is unreachable. This is
    // what makes a cold start / second visit to an album feel instant.
    // ---------------------------------------------------------------------

    private suspend fun cachedText(
        key: String,
        ttlMs: Long,
        refresh: Boolean = false,
        fetch: suspend () -> String
    ): String {
        val cached = cache?.read(key)
        val age = cached?.let { System.currentTimeMillis() - it.savedAt }
        if (!refresh && cached != null && age != null && age in 0 until ttlMs) {
            return cached.body
        }
        return try {
            val fresh = fetch()
            cache?.write(key, fresh)
            fresh
        } catch (e: Exception) {
            cached?.body ?: throw e
        }
    }

    suspend fun clearHomeFeedCache() {
        cache?.let { c ->
            c.evict(HOME_SECTIONS_KEY)
            c.evict(chartKey(50))
            c.evict(spotifyChartKey(CHART_COUNTRY, 50))
        }
    }

    /** Snapshot helpers used by the home screen to paint before the network answers. */
    suspend fun homeSectionsSnapshot(): List<HomeSection>? =
        cache?.read(HOME_SECTIONS_KEY)?.let { entry ->
            runCatching { json.decodeFromString<List<HomeSection>>(entry.body) }.getOrNull()
        }

    /** Last chart written to disk — Spotify first so a cold start paints the ranked one. */
    suspend fun chartSnapshot(limit: Int = 50, country: String = CHART_COUNTRY): ChartFeed? {
        val keys = listOf(spotifyChartKey(country, limit), chartKey(limit))
        return keys.firstNotNullOfOrNull { key ->
            cache?.read(key)?.let { entry ->
                runCatching { json.decodeFromString<ChartFeed>(entry.body) }.getOrNull()
                    ?.takeIf { it.tracks.isNotEmpty() }
            }
        }
    }

    private fun chartKey(limit: Int) = "chart_yt:$limit"

    private fun spotifyChartKey(country: String, limit: Int) = "chart_sp:$country:$limit"

    /** Reads a cache entry only while it is younger than [ttlMs]; stale entries are ignored. */
    private suspend inline fun <reified T> freshCache(key: String, ttlMs: Long, refresh: Boolean): T? {
        if (refresh) {
            cache?.evict(key)
            return null
        }
        val entry = cache?.read(key) ?: return null
        if (System.currentTimeMillis() - entry.savedAt > ttlMs) return null
        return runCatching { json.decodeFromString<T>(entry.body) }.getOrNull()
    }

    /**
     * Market chart: Spotify ranks first (real positions, play counts and week-on-week movement),
     * YouTube Music charts are the fallback. The endpoint is unofficial, so a failure here is
     * expected rather than exceptional — either way the home feed must still get a chart.
     */
    suspend fun chart(
        limit: Int = 50,
        refresh: Boolean = false,
        country: String = CHART_COUNTRY
    ): ChartFeed {
        spotifyChart(limit, refresh, country)?.let { if (it.tracks.isNotEmpty()) return it }
        val key = chartKey(limit)
        freshCache<ChartFeed>(key, TTL_CHART_MS, refresh)?.let { if (it.tracks.isNotEmpty()) return it }
        val feeds = runCatching { InnerTubeService.getCharts(limit) }.getOrDefault(emptyList())
        val feed = feeds.firstOrNull() ?: ChartFeed(title = "Top Indonesia", tracks = emptyList())
        if (feed.tracks.isNotEmpty()) cache?.write(key, json.encodeToString(feed))
        return feed
    }

    /** The market chart without the YouTube fallback; null when Spotify had nothing to rank. */
    suspend fun spotifyChartFeed(
        limit: Int = 50,
        refresh: Boolean = false,
        country: String = CHART_COUNTRY
    ): ChartFeed? = spotifyChart(limit, refresh, country)?.takeIf { it.tracks.isNotEmpty() }

    /** Cached Spotify chart, or null when the endpoint failed to return a ranked chart. */
    private suspend fun spotifyChart(limit: Int, refresh: Boolean, country: String): ChartFeed? {
        val key = spotifyChartKey(country, limit)
        freshCache<ChartFeed>(key, TTL_SPOTIFY_CHART_MS, refresh)?.let { return it }
        val feed = runCatching { SpotifyMetadata.getCharts(country, top = "daily") }
            .getOrNull()
            ?.toChartFeed()
            ?: return null
        // An empty chart is not worth remembering.
        if (feed.tracks.isNotEmpty()) cache?.write(key, json.encodeToString(feed))
        return feed
    }

    /**
     * Spotify search only. YouTube supplies audio at play time (via the title/artist fallback in
     * [InnerTubeService.resolveTrackStream]), never metadata, so nothing here is merged.
     * [continuation] is the next Spotify offset.
     */
    suspend fun search(query: String, continuation: String? = null, limit: Int = 20): SearchResult {
        val pageSize = limit.coerceIn(1, 50)
        val offset = continuation?.toIntOrNull()?.coerceAtLeast(0) ?: 0
        val page = try {
            SpotifyMetadata.search(query, limit = pageSize, offset = offset)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return SearchResult(emptyList(), failed = true)
        }
        val tracks = page.tracks.map { it.toTrack() }

        // Performers first: a song-title query must show who plays the song, not whoever's name
        // contains the words. Name-matched Spotify artists are only the fallback for a query that
        // returned no tracks at all.
        val performers = creditedArtists(page.tracks, page.artists)
        val matchedByName = page.artists
            .filter { queryMatchesName(query, it.name) }
            .map { it.toArtistSummary() }

        return SearchResult(
            tracks = tracks,
            artists = (performers.ifEmpty { matchedByName }).take(SEARCH_ARTIST_LIMIT),
            // Album and playlist shelves are left out: search shows artists and songs only.
            playlists = emptyList(),
            continuation = if (tracks.isEmpty()) null else (offset + pageSize).toString()
        )
    }

    /** Spotify only — a non-Spotify id has no detail page to show. */
    suspend fun album(id: String): AlbumDetail =
        SpotifyMetadata.getAlbum(id).toAlbumDetail()

    /**
     * Backend catalog sections: curated searches against the Spotify catalog. Every track keeps
     * its Spotify id, so lyrics and credits resolve through the backend too.
     */
    suspend fun homeSections(refresh: Boolean = false): List<HomeSection> {
        val key = HOME_SECTIONS_KEY
        freshCache<List<HomeSection>>(key, TTL_HOME_SECTIONS_MS, refresh)?.let { return it }
        val queries = listOf(
            "Pop" to "pop",
            "Musik Indonesia" to "musik indonesia",
            "K-Pop" to "k-pop",
            "Hip-Hop" to "hip hop",
            "Rock" to "rock hits",
            "R&B" to "r&b",
            "Dance" to "edm",
            "Jazz" to "jazz"
        )
        val results = coroutineScope {
            queries.map { (label, q) ->
                async {
                    label to runCatching { SpotifyMetadata.search(q, limit = 12) }
                        .getOrNull()?.tracks.orEmpty()
                }
            }.awaitAll()
        }
        val seen = mutableSetOf<String>()
        val sections = results.mapNotNull { (label, tracks) ->
            val songs = tracks.map { it.toTrack() }
                .filter { seen.add(it.id) }
                .take(12)
            if (songs.isEmpty()) {
                null
            } else {
                HomeSection(
                    id = "home-$label",
                    title = label,
                    variant = "song",
                    items = songs.map { track ->
                        HomeSectionItem(
                            type = "song",
                            id = track.id,
                            title = track.displayTitle,
                            image = track.image,
                            track = track
                        )
                    }
                )
            }
        }
        if (sections.isNotEmpty()) cache?.write(key, json.encodeToString(sections))
        return sections
    }

    /** Spotify only: a display name is resolved through Spotify search, never a YouTube channel. */
    suspend fun resolveArtistId(name: String): String? {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return null
        return runCatching {
            SpotifyMetadata.search(trimmed, limit = 5).artists
                .firstOrNull { queryMatchesName(trimmed, it.name) }
                ?.id
        }.getOrNull()
    }

    /** Spotify only — any other id has no artist page here. */
    suspend fun artist(id: String): ArtistDetail =
        SpotifyMetadata.getArtist(id).toArtistDetail()

    /** Browse category page: curated sections of playlists, albums, and sub-genres. */
    suspend fun genrePage(id: String): SpotifyGenrePage = SpotifyMetadata.getGenre(id)

    suspend fun playlistDetail(id: String, fetchAll: Boolean = true): Pair<String, List<Track>> {
        val detail = SpotifyMetadata.getPlaylist(id).toPlaylist()
        return detail.name to detail.tracks
    }

    suspend fun playlist(id: String): List<Track> = playlistDetail(id).second

    private fun cleanForLyricsSearch(title: String): String {
        var s = title
        val patterns = listOf(
            Regex("""\s*[(\[]\s*(feat|ft|featuring|with)\b[^)\]]*[)\]]""", RegexOption.IGNORE_CASE),
            Regex("""\s+(feat|ft|featuring)\.?\s+.*$""", RegexOption.IGNORE_CASE),
            Regex("""\s*[(\[]\s*(official\s*)?(music\s*)?(video|audio|visuali[sz]er|lyrics?\s*video|lyrics?|m/?v|hd|hq|4k|full\s*song)\s*[)\]]""", RegexOption.IGNORE_CASE),
            Regex("""\s*[(\[]\s*official\s*[)\]]""", RegexOption.IGNORE_CASE)
        )
        patterns.forEach { s = it.replace(s, " ") }
        return s.replace(Regex("""\s+"""), " ").trim().trimEnd(',', '-', '–', '—').trim().ifBlank { title.trim() }
    }

    private fun cleanTitleForMatch(s: String): String {
        return s.replace(Regex("""[\(\[].*?[\)\]]"""), "")
            .replace(Regex("""\s*-\s*(live|remaster|remastered|radio edit|bonus|feat|acoustic|version|instrumental).*""", RegexOption.IGNORE_CASE), "")
            .replace(Regex("""[^a-zA-Z0-9]"""), "")
            .lowercase()
    }

    /** Loose "does this catalog name answer the query" test: normalized equality or containment. */
    internal fun queryMatchesName(query: String, name: String): Boolean {
        val q = cleanTitleForMatch(query)
        val n = cleanTitleForMatch(name)
        if (q.isEmpty() || n.isEmpty()) return false
        return n == q || n.contains(q) || q.contains(n)
    }

    suspend fun lyrics(track: Track): LyricsResult {
        val response = if (track.id.isSpotifyCatalogId()) {
            client.get("https://blexsy.blek.my.id/v1/track/${track.id}/lyrics")
        } else {
            client.get("https://blexsy.blek.my.id/v1/lyrics") {
                parameter("title", track.displayTitle.trim())
                parameter("artist", track.artist.trim())
                track.album.trim().takeIf { it.isNotEmpty() }?.let { parameter("album", it) }
                track.durationMs?.div(1000L)?.takeIf { it in 1L..86400L }?.let { parameter("duration_secs", it) }
            }
        }
        if (!response.status.isSuccess()) {
            throw ApiException("Gagal memuat lirik (HTTP ${response.status.value})", response.status.value)
        }
        return parseBackendLyrics(json.parseToJsonElement(response.bodyAsText()).jsonObject)
    }
    suspend fun searchSuggest(query: String): List<String> {
        val q = query.trim()
        if (q.length < 2) return emptyList()
        val cacheKey = "suggest:${q.lowercase()}"
        return runCatching {
            val jsonText = cachedText(cacheKey, TTL_SUGGEST_MS) {
                val list = SpotifyMetadata.searchSuggest(q)
                if (list.isNotEmpty()) {
                    json.encodeToString(list)
                } else {
                    throw ApiException("No suggestions")
                }
            }
            json.decodeFromString<List<String>>(jsonText)
        }.getOrElse {
            runCatching { SpotifyMetadata.searchSuggest(q) }.getOrDefault(emptyList())
        }
    }

    suspend fun credits(track: Track): TrackCredits {
        val cacheKey = "credits:${track.id.ifBlank { "${track.artist}:${track.title}" }}"
        return runCatching {
            val jsonText = cachedText(cacheKey, TTL_CREDITS_MS) {
                val res = resolveCredits(track)
                if (res.roles.isNotEmpty()) {
                    json.encodeToString(TrackCredits.serializer(), res)
                } else {
                    throw ApiException("No credits found")
                }
            }
            json.decodeFromString(TrackCredits.serializer(), jsonText)
        }.getOrElse { resolveCredits(track) }
    }

    suspend fun credits(trackId: String): TrackCredits {
        if (trackId.isSpotifyCatalogId()) {
            runCatching {
                SpotifyMetadata.getCredits(trackId)
            }.getOrNull()?.takeIf { it.roles.isNotEmpty() }?.let { return it }
        }
        return fetchCredits(trackId, "", "")
    }

    private suspend fun resolveCredits(track: Track): TrackCredits {
        val cleanTitle = cleanForLyricsSearch(track.displayTitle)
        val cleanArtist = track.artist.split(",", "&", "feat.", "ft.").firstOrNull()?.trim() ?: track.artist

        // 1. Direct Spotify track credits if Spotify catalog id
        if (track.id.isSpotifyCatalogId()) {
            val spCredits = runCatching { SpotifyMetadata.getCredits(track.id) }.getOrNull()
            if (spCredits != null && spCredits.roles.isNotEmpty()) {
                return spCredits.copy(title = track.displayTitle.ifBlank { spCredits.title })
            }
        }

        // 2. Resolve via Spotify search if YouTube id
        val spSearchResults = runCatching {
            SpotifyMetadata.search("$cleanTitle $cleanArtist", limit = 1)
        }.getOrNull()
        val spTrackId = spSearchResults?.tracks?.firstOrNull()?.id
        if (!spTrackId.isNullOrBlank()) {
            val spCredits = runCatching { SpotifyMetadata.getCredits(spTrackId) }.getOrNull()
            if (spCredits != null && spCredits.roles.isNotEmpty()) {
                return spCredits.copy(trackId = track.id, title = track.displayTitle.ifBlank { spCredits.title })
            }
        }

        // 3. Fallback to third-party lrc.red / LRCLIB
        return fetchCredits(track.id, cleanTitle, cleanArtist)
    }

    private suspend fun fetchCredits(trackId: String, title: String, artist: String): TrackCredits {
        val query = "$title $artist".trim().ifBlank { trackId }
        val cacheKey = "credits:${trackId.ifBlank { query }}"
        val raw = runCatching {
            cachedText(cacheKey, TTL_CREDITS_MS) {
                val searchRes = client.get("https://lrc.red/search.json") {
                    parameter("q", query)
                    header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
                }
                if (!searchRes.status.isSuccess()) return@cachedText ""
                val searchObj = json.parseToJsonElement(searchRes.bodyAsText()).jsonObject
                val isrc = searchObj["hits"]?.jsonArray?.firstOrNull()?.jsonObject?.get("isrc")?.jsonPrimitive?.contentOrNull
                if (isrc.isNullOrBlank()) return@cachedText ""

                val detailRes = client.get("https://lrc.red/s/$isrc.json") {
                    header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
                }
                if (!detailRes.status.isSuccess()) return@cachedText ""
                detailRes.bodyAsText()
            }
        }.getOrDefault("")

        if (raw.isBlank()) {
            return TrackCredits(trackId = trackId, title = title, roles = emptyList(), sources = emptyList())
        }

        return try {
            val d = json.parseToJsonElement(raw).jsonObject
            val roles = mutableListOf<CreditRole>()

            d["songwriters"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull?.takeIf { s -> s.isNotBlank() } }?.let { writers ->
                if (writers.isNotEmpty()) {
                    roles.add(CreditRole(title = "Written by", people = writers.map { CreditPerson(name = it) }))
                }
            }
            d["artist"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }?.let { art ->
                roles.add(CreditRole(title = "Performed by", people = listOf(CreditPerson(name = art))))
            }
            d["album"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }?.let { alb ->
                roles.add(CreditRole(title = "Album", people = listOf(CreditPerson(name = alb))))
            }
            d["released"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }?.let { rel ->
                roles.add(CreditRole(title = "Released", people = listOf(CreditPerson(name = rel))))
            }
            d["genres"]?.jsonArray?.mapNotNull { it.jsonPrimitive.contentOrNull?.takeIf { g -> g.isNotBlank() } }?.let { genres ->
                if (genres.isNotEmpty()) {
                    roles.add(CreditRole(title = "Genre", people = listOf(CreditPerson(name = genres.joinToString(", ")))))
                }
            }
            d["language"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }?.let { lang ->
                roles.add(CreditRole(title = "Language", people = listOf(CreditPerson(name = lang.uppercase()))))
            }

            TrackCredits(
                trackId = trackId,
                title = d["title"]?.jsonPrimitive?.contentOrNull ?: title,
                roles = roles,
                sources = listOf("lrc.red / LRCLIB")
            )
        } catch (_: Exception) {
            TrackCredits(trackId = trackId, title = title, roles = emptyList(), sources = emptyList())
        }
    }

}
