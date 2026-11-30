package com.blek.blexsy.data

import com.blek.blexsy.model.AlbumSummary
import com.blek.blexsy.model.ArtistSummary
import com.blek.blexsy.model.Playlist
import com.blek.blexsy.model.Track
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.UUID

/**
 * Local-first view of the user's library, with optional Blexsy Cloud Account write-through.
 */
class LibraryRepository(
    private val storage: LibraryStorage = InMemoryLibraryStorage()
) {
    private val _favorites = MutableStateFlow(storage.readFavorites())
    val favorites: StateFlow<List<Track>> = _favorites.asStateFlow()

    private val _playlists = MutableStateFlow(storage.readPlaylists())
    val playlists: StateFlow<List<Playlist>> = _playlists.asStateFlow()

    private val _recentTracks = MutableStateFlow(storage.readRecent())
    val recentTracks: StateFlow<List<Track>> = _recentTracks.asStateFlow()

    private val _playCounts = MutableStateFlow(storage.readPlayCounts())
    val playCounts: StateFlow<Map<String, Int>> = _playCounts.asStateFlow()

    private val _followedArtists = MutableStateFlow(storage.readFollowedArtists())
    val followedArtists: StateFlow<List<ArtistSummary>> = _followedArtists.asStateFlow()

    private val _savedAlbums = MutableStateFlow(storage.readSavedAlbums())
    val savedAlbums: StateFlow<List<AlbumSummary>> = _savedAlbums.asStateFlow()

    fun isFavorite(trackId: String): Boolean = _favorites.value.any { it.id == trackId }

    fun toggleFavorite(track: Track) {
        val liked = _favorites.value.none { it.id == track.id }
        val next = if (liked) {
            listOf(track) + _favorites.value.filterNot { it.id == track.id }
        } else {
            _favorites.value.filterNot { it.id == track.id }
        }
        writeFavorites(next)
        if (liked) {
            BlexsyAccountManager.pushSaveFavoriteAsync(track)
        } else {
            BlexsyAccountManager.pushRemoveFavoriteAsync(track.id)
        }
    }

    fun toggleFollowArtist(artist: ArtistSummary) {
        val exists = _followedArtists.value.any {
            it.id.equals(artist.id, ignoreCase = true) ||
                it.name.trim().equals(artist.name.trim(), ignoreCase = true)
        }
        val next = if (exists) {
            _followedArtists.value.filterNot {
                it.id.equals(artist.id, ignoreCase = true) ||
                    it.name.trim().equals(artist.name.trim(), ignoreCase = true)
            }
        } else {
            listOf(artist) + _followedArtists.value
        }
        _followedArtists.value = next
        storage.writeFollowedArtists(next)
        if (exists) {
            BlexsyAccountManager.pushRemoveArtistAsync(artist.id)
        } else {
            BlexsyAccountManager.pushSaveArtistAsync(artist)
        }
    }

    fun toggleSaveAlbum(album: AlbumSummary) {
        val exists = _savedAlbums.value.any { it.id == album.id }
        val next = if (exists) {
            _savedAlbums.value.filterNot { it.id == album.id }
        } else {
            listOf(album) + _savedAlbums.value
        }
        _savedAlbums.value = next
        storage.writeSavedAlbums(next)
        if (exists) {
            BlexsyAccountManager.pushRemoveAlbumAsync(album.id)
        } else {
            BlexsyAccountManager.pushSaveAlbumAsync(album)
        }
    }

    /** Record a spin: bump the play count and move the track to the top of the history. */
    fun recordRecent(track: Track) {
        val stampedTrack = if (track.playedAt.isNullOrBlank()) {
            val sdf = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }
            track.copy(playedAt = sdf.format(java.util.Date()))
        } else track

        val currentCounts = _playCounts.value.toMutableMap()
        val newCount = (currentCounts[stampedTrack.id] ?: (stampedTrack.playCount ?: 0)) + 1
        currentCounts[stampedTrack.id] = newCount
        _playCounts.value = currentCounts
        storage.writePlayCounts(currentCounts)

        val trackWithCount = stampedTrack.copy(playCount = newCount)
        val updated = (listOf(trackWithCount) + _recentTracks.value.filterNot { it.id == trackWithCount.id })
            .take(MAX_RECENT_TRACKS)
        writeRecent(updated)
        BlexsyAccountManager.pushHistoryAsync(stampedTrack)
    }

    fun createPlaylist(name: String, tracks: List<Track> = emptyList()): Playlist {
        val localId = "pl-" + UUID.randomUUID()
        val playlist = Playlist(
            id = localId,
            name = name,
            tracks = tracks,
            updatedAt = System.currentTimeMillis()
        )
        writePlaylists(_playlists.value + playlist)
        if (BlexsyAccountManager.session.value != null) {
            BlexsyAccountManager.pushCreatePlaylistAsync(name, tracks) { serverId ->
                val current = _playlists.value
                if (current.any { it.id == localId }) {
                    writePlaylists(
                        current.map { pl ->
                            if (pl.id == localId) pl.copy(id = serverId) else pl
                        }
                    )
                }
            }
        }
        return playlist
    }

    fun addTrackToPlaylist(playlist: Playlist, track: Track) {
        val current = _playlists.value
        val target = current.firstOrNull { it.id == playlist.id } ?: playlist
        if (target.tracks.any { it.id == track.id }) return
        val updated = target.copy(
            tracks = target.tracks + track,
            updatedAt = System.currentTimeMillis()
        )
        writePlaylists(current.map { if (it.id == target.id) updated else it })
        BlexsyAccountManager.pushAddTrackToPlaylistAsync(target.id, track)
    }

    fun removeTrackFromPlaylist(playlistId: String, trackId: String) {
        val current = _playlists.value
        val target = current.firstOrNull { it.id == playlistId } ?: return
        if (target.tracks.none { it.id == trackId }) return
        val updated = target.copy(
            tracks = target.tracks.filterNot { it.id == trackId },
            updatedAt = System.currentTimeMillis()
        )
        writePlaylists(current.map { if (it.id == target.id) updated else it })
        BlexsyAccountManager.pushRemoveTrackFromPlaylistAsync(target.id, trackId)
    }

    fun updatePlaylist(
        playlistId: String,
        name: String? = null,
        description: String? = null,
        image: String? = null,
        clearImage: Boolean = false
    ) {
        val current = _playlists.value
        val target = current.firstOrNull { it.id == playlistId } ?: return
        val nextName = name?.trim()?.takeIf { it.isNotEmpty() } ?: target.name
        val nextDesc = if (description != null) description.trim().takeIf { it.isNotEmpty() } else target.description
        val nextImage = when {
            clearImage -> null
            image != null -> image.trim().takeIf { it.isNotEmpty() }
            else -> target.image
        }
        val updated = target.copy(
            name = nextName,
            description = nextDesc,
            image = nextImage,
            updatedAt = System.currentTimeMillis()
        )
        writePlaylists(current.map { if (it.id == playlistId) updated else it })
        BlexsyAccountManager.pushUpdatePlaylistAsync(
            playlistId = playlistId,
            name = name,
            description = description,
            image = image,
            clearImage = clearImage
        )
    }

    fun reorderPlaylistTracks(playlistId: String, fromIndex: Int, toIndex: Int) {
        val current = _playlists.value
        val target = current.firstOrNull { it.id == playlistId } ?: return
        if (fromIndex !in target.tracks.indices || toIndex !in target.tracks.indices || fromIndex == toIndex) {
            return
        }
        val mutable = target.tracks.toMutableList()
        val moved = mutable.removeAt(fromIndex)
        mutable.add(toIndex, moved)
        val updated = target.copy(tracks = mutable, updatedAt = System.currentTimeMillis())
        writePlaylists(current.map { if (it.id == playlistId) updated else it })
        val insertBefore = if (toIndex > fromIndex) toIndex + 1 else toIndex
        BlexsyAccountManager.pushReorderPlaylistTracksAsync(
            playlistId = playlistId,
            rangeStart = fromIndex,
            rangeLength = 1,
            insertBefore = insertBefore
        )
    }

    fun deletePlaylist(playlist: Playlist) {
        writePlaylists(_playlists.value.filterNot { it.id == playlist.id })
        BlexsyAccountManager.pushDeletePlaylistAsync(playlist.id)
    }

    fun replacePlaylists(updated: List<Playlist>) {
        writePlaylists(updated)
    }

    /**
     * Merges playlists, listening history, liked tracks, saved albums, and stats fetched from the
     * Blexsy cloud account (`spotifree-rs`) ahead of local-only entries without losing local data.
     */
    fun mergeBlexsyAccountSync(
        cloudPlaylists: List<Playlist>,
        cloudHistory: List<Track>,
        cloudFavorites: List<Track>? = null,
        cloudAlbums: List<AlbumSummary>? = null,
        cloudArtists: List<ArtistSummary>? = null,
        cloudStats: BlexsyAccountStats? = null
    ) {
        val incomingIds = cloudPlaylists.map { it.id }.toSet()
        val keptLocal = _playlists.value.filter { pl ->
            pl.id !in incomingIds && (pl.id.startsWith("pl-") || pl.id.startsWith("sp-"))
        }
        writePlaylists(cloudPlaylists + keptLocal)
        if (cloudHistory.isNotEmpty()) {
            mergeCloudRecentTracks(cloudHistory)
        }
        if (cloudFavorites != null) {
            val localOnlyFavs = _favorites.value.filter { BlexsyAccountRules.detectTrackSource(it.id) == null }
            val mergedFavs = (cloudFavorites + localOnlyFavs).distinctBy { it.id }
            writeFavorites(mergedFavs)
        }
        if (cloudAlbums != null) {
            val localOnlyAlbums = _savedAlbums.value.filter { !BlexsyAccountRules.isSpotifyAlbumId(it.id) }
            val mergedAlbums = (cloudAlbums + localOnlyAlbums).distinctBy { it.id }
            _savedAlbums.value = mergedAlbums
            storage.writeSavedAlbums(mergedAlbums)
        }
        if (cloudArtists != null) {
            val localOnlyArtists = _followedArtists.value.filter { !BlexsyAccountRules.isSpotifyArtistId(it.id) }
            val mergedArtists = (cloudArtists + localOnlyArtists).distinctBy { it.id }
            _followedArtists.value = mergedArtists
            storage.writeFollowedArtists(mergedArtists)
        }
        if (cloudStats != null && cloudStats.topTracks.isNotEmpty()) {
            val mergedCounts = _playCounts.value.toMutableMap()
            for (top in cloudStats.topTracks) {
                val cur = mergedCounts[top.track.id] ?: 0
                if (top.playCount > cur) {
                    mergedCounts[top.track.id] = top.playCount
                }
            }
            _playCounts.value = mergedCounts
            storage.writePlayCounts(mergedCounts)
        }
    }

    /**
     * Merges cross-device cloud recent tracks with local recent tracks,
     * placing the latest cloud history at the top so devices stay in sync.
     */
    fun mergeCloudRecentTracks(cloudRecents: List<Track>): List<Track> {
        if (cloudRecents.isEmpty()) return _recentTracks.value
        val counts = _playCounts.value
        val merged = (cloudRecents + _recentTracks.value)
            .distinctBy { it.id }
            .map { track ->
                val count = counts[track.id] ?: track.playCount
                if (count != null && count != track.playCount) track.copy(playCount = count) else track
            }
            .take(MAX_RECENT_TRACKS)
        writeRecent(merged)
        return merged
    }

    /** Re-reads the persisted mirror. Kept for callers that used to trigger a server pull. */
    fun refresh() {
        _favorites.value = storage.readFavorites()
        _playlists.value = storage.readPlaylists()
        _recentTracks.value = storage.readRecent()
        _playCounts.value = storage.readPlayCounts()
        _followedArtists.value = storage.readFollowedArtists()
        _savedAlbums.value = storage.readSavedAlbums()
    }

    /** Drops the local mirror, e.g. on a manual reset. */
    fun signOut() {
        writeFavorites(emptyList())
        writePlaylists(emptyList())
        writeRecent(emptyList())
        _playCounts.value = emptyMap()
        storage.writePlayCounts(emptyMap())
        _followedArtists.value = emptyList()
        storage.writeFollowedArtists(emptyList())
        _savedAlbums.value = emptyList()
        storage.writeSavedAlbums(emptyList())
    }

    fun shutdown() {
        // Nothing to tear down: there is no background sync loop anymore.
    }

    private fun writeFavorites(tracks: List<Track>) {
        _favorites.value = tracks
        storage.writeFavorites(tracks)
    }

    private fun writePlaylists(playlists: List<Playlist>) {
        _playlists.value = playlists
        storage.writePlaylists(playlists)
    }

    private fun writeRecent(tracks: List<Track>) {
        _recentTracks.value = tracks
        storage.writeRecent(tracks)
    }

    companion object {
        private const val MAX_RECENT_TRACKS = 50
    }
}
