use crate::models::{
    AlbumDetail, AlbumSummary, ArtistDetail, ArtistSummary, BrowseCategory, ChartFeed, CreditPerson,
    CreditRole, ExternalLink, GenrePage, GenrePlaylistItem, GenreSection, HomeSection,
    PinnedPick, Playlist, PlaylistDetail, SearchResultData, TopCity, Track, TrackCredits,
};
use reqwest::Client;
use serde_json::Value;

const BASE_URL: &str = "https://blexsy.blek.my.id";

#[derive(Clone)]
pub struct SpotifyClient {
    pub http: Client,
}

impl SpotifyClient {
    pub fn new() -> Self {
        let http = Client::builder()
            .user_agent("Blexsy/1.0 (Desktop; Rust)")
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| Client::new());
        Self { http }
    }

    pub async fn get_charts(&self, country: &str) -> Result<ChartFeed, String> {
        let url = format!("{BASE_URL}/v1/charts/{}?top=daily", country.trim().to_lowercase());
        let resp = self.http.get(&url).send().await.map_err(|e| e.to_string())?;
        let root: Value = resp.json().await.map_err(|e| e.to_string())?;

        let charts = root.get("charts").and_then(|c| c.as_array());
        let primary = charts.and_then(|arr| {
            arr.iter().find(|c| {
                c.get("entries")
                    .and_then(|e| e.as_array())
                    .map(|a| !a.is_empty())
                    .unwrap_or(false)
            })
        });

        let title = primary
            .and_then(|p| p.get("name"))
            .and_then(|n| n.as_str())
            .unwrap_or("Top 50 – Indonesia")
            .to_string();
        let subtitle = primary
            .and_then(|p| p.get("description"))
            .and_then(|d| d.as_str())
            .map(|s| s.to_string());

        let mut tracks = Vec::new();
        if let Some(entries) = primary.and_then(|p| p.get("entries")).and_then(|e| e.as_array()) {
            for (idx, entry) in entries.iter().enumerate() {
                if let Some(t_val) = entry.get("track") {
                    if let Some(mut t) = parse_spotify_flat_track(t_val) {
                        let pos = entry
                            .get("position")
                            .and_then(|p| p.as_i64())
                            .map(|p| p as i32)
                            .unwrap_or((idx + 1) as i32);
                        t.rank = Some(pos);
                        if let Some(prev) = entry.get("previous").and_then(|p| p.as_i64()) {
                            let prev_i = prev as i32;
                            if prev_i <= 0 {
                                t.rank_status = Some("new".to_string());
                            } else if pos < prev_i {
                                t.rank_status = Some("up".to_string());
                            } else if pos > prev_i {
                                t.rank_status = Some("down".to_string());
                            } else {
                                t.rank_status = Some("same".to_string());
                            }
                        }
                        tracks.push(t);
                    }
                }
            }
        }

        let mut trending = Vec::new();
        if let Some(tr_arr) = root.get("trending").and_then(|t| t.as_array()) {
            for t_val in tr_arr {
                if let Some(t) = parse_spotify_flat_track(t_val) {
                    trending.push(t);
                }
            }
        }

        let mut popular_artists = Vec::new();
        if let Some(ar_arr) = root.get("popular_artists").and_then(|a| a.as_array()) {
            for a_val in ar_arr {
                if let Some(art) = parse_spotify_flat_artist(a_val) {
                    popular_artists.push(art);
                }
            }
        }

        let mut popular_albums = Vec::new();
        if let Some(al_arr) = root.get("popular_albums").and_then(|a| a.as_array()) {
            for al_val in al_arr {
                if let Some(alb) = parse_spotify_flat_album(al_val) {
                    popular_albums.push(alb);
                }
            }
        }

        Ok(ChartFeed {
            title,
            subtitle,
            tracks,
            trending,
            popular_artists,
            popular_albums,
        })
    }

    /// Backend-only radio: Spotify "recommended for track" payload (~5 tracks per seed).
    /// Non-Spotify seeds (legacy YouTube IDs) are resolved through catalog search first.
    pub async fn get_radio_recommendations(&self, seed: &Track) -> Vec<Track> {
        let spotify_id = if is_spotify_catalog_id(&seed.id) {
            seed.id.clone()
        } else {
            let query = format!("{} {}", seed.artist.trim(), seed.title.trim());
            let query = query.trim();
            if query.is_empty() {
                return Vec::new();
            }
            let Ok(res) = self.search(query, 5, 0).await else {
                return Vec::new();
            };
            match res.tracks.into_iter().find(|t| is_spotify_catalog_id(&t.id)) {
                Some(t) => t.id,
                None => return Vec::new(),
            }
        };

        let url = format!("{BASE_URL}/v1/track/{spotify_id}/recommendations");
        let Ok(resp) = self.http.get(&url).send().await else {
            return Vec::new();
        };
        let Ok(root) = resp.json::<Value>().await else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let mut seen = std::collections::HashSet::new();
        if let Some(items) = root
            .pointer("/seoRecommendedTrack/items")
            .and_then(|i| i.as_array())
        {
            for item in items {
                if let Some(t) = parse_graphql_track(item) {
                    if seen.insert(t.id.clone()) {
                        out.push(t);
                    }
                }
            }
        }
        out
    }

    /// Backend-only home sections: curated catalog searches, all Spotify catalog IDs.
    pub async fn get_dynamic_sections(&self) -> Vec<HomeSection> {
        const QUERIES: &[(&str, &str)] = &[
            ("Pop", "pop"),
            ("Musik Indonesia", "musik indonesia"),
            ("K-Pop", "k-pop"),
            ("Hip-Hop", "hip hop"),
            ("Rock", "rock hits"),
            ("R&B", "r&b"),
            ("Dance", "edm"),
            ("Jazz", "jazz"),
        ];
        let futs = QUERIES.iter().map(|(label, q)| async move {
            self.search(q, 12, 0)
                .await
                .ok()
                .map(|res| (label.to_string(), res.tracks))
        });
        let results = futures_util::future::join_all(futs).await;
        let mut seen = std::collections::HashSet::new();
        results
            .into_iter()
            .flatten()
            .filter_map(|(title, tracks)| {
                let tracks: Vec<Track> = tracks
                    .into_iter()
                    .filter(|t| seen.insert(t.id.clone()))
                    .take(12)
                    .collect();
                if tracks.is_empty() {
                    None
                } else {
                    Some(HomeSection { title, tracks })
                }
            })
            .collect()
    }

    pub async fn search(
        &self,
        query: &str,
        limit: i32,
        offset: i32,
    ) -> Result<SearchResultData, String> {
        let q = urlencoding::encode(query.trim());
        let lim = limit.clamp(1, 50);
        let off = offset.max(0);
        let url = format!("{BASE_URL}/v1/search?q={q}&limit={lim}&offset={off}");
        let resp = self.http.get(&url).send().await.map_err(|e| e.to_string())?;
        let root: Value = resp.json().await.map_err(|e| e.to_string())?;

        let mut tracks = Vec::new();
        if let Some(arr) = root.get("tracks").and_then(|t| t.as_array()) {
            for v in arr {
                if let Some(t) = parse_spotify_flat_track(v) {
                    tracks.push(t);
                }
            }
        }

        let mut artists = Vec::new();
        if let Some(arr) = root.get("artists").and_then(|a| a.as_array()) {
            for v in arr {
                if let Some(a) = parse_spotify_flat_artist(v) {
                    artists.push(a);
                }
            }
        }

        let mut albums = Vec::new();
        if let Some(arr) = root.get("albums").and_then(|a| a.as_array()) {
            for v in arr {
                if let Some(al) = parse_spotify_flat_album(v) {
                    albums.push(al);
                }
            }
        }

        let mut playlists = Vec::new();
        if let Some(arr) = root.get("playlists").and_then(|p| p.as_array()) {
            for v in arr {
                let id = v
                    .get("id")
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string();
                let name = v
                    .get("name")
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string();
                if id.is_empty() || name.is_empty() {
                    continue;
                }
                let image = v
                    .get("image")
                    .and_then(|s| s.as_str())
                    .map(normalize_spotify_image);
                let owner = v
                    .get("owner")
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string());
                playlists.push(Playlist {
                    id,
                    name,
                    cover_image: image,
                    author: owner,
                    tracks: Vec::new(),
                    description: None,
                });
            }
        }

        Ok(SearchResultData {
            tracks,
            artists,
            albums,
            playlists,
        })
    }

    pub async fn search_suggest(&self, query: &str) -> Vec<String> {
        let q = query.trim();
        if q.len() < 2 {
            return Vec::new();
        }
        let enc = urlencoding::encode(q);
        let url = format!("{BASE_URL}/v1/search/suggest?q={enc}");
        let Ok(resp) = self.http.get(&url).send().await else {
            return Vec::new();
        };
        let Ok(root) = resp.json::<Value>().await else {
            return Vec::new();
        };
        let mut out = Vec::new();
        if let Some(items) = root
            .pointer("/searchV2/topResultsV2/itemsV2")
            .and_then(|i| i.as_array())
        {
            for item in items {
                let text = item
                    .pointer("/item/data/name")
                    .or_else(|| item.pointer("/item/data/profile/name"))
                    .or_else(|| item.pointer("/item/data/query"))
                    .and_then(|t| t.as_str());
                if let Some(s) = text {
                    let trimmed = s.trim().to_string();
                    if !trimmed.is_empty() && !out.contains(&trimmed) {
                        out.push(trimmed);
                    }
                }
            }
        }
        out
    }

    pub async fn get_browse(&self) -> Vec<BrowseCategory> {
        let url = format!("{BASE_URL}/v1/browse");
        let Ok(resp) = self.http.get(&url).send().await else {
            return Vec::new();
        };
        let Ok(arr) = resp.json::<Vec<Value>>().await else {
            return Vec::new();
        };
        arr.into_iter()
            .filter_map(|v| {
                let id = v.get("id")?.as_str()?.to_string();
                let title = v.get("title")?.as_str()?.to_string();
                let color = v.get("color").and_then(|c| c.as_str()).map(|s| s.to_string());
                let image_url = v
                    .get("image_url")
                    .and_then(|i| i.as_str())
                    .map(normalize_spotify_image);
                Some(BrowseCategory {
                    id,
                    title,
                    color,
                    image_url,
                })
            })
            .collect()
    }

    pub async fn get_genre(&self, genre_id: &str) -> Result<GenrePage, String> {
        let id = genre_id.trim();
        let url = format!("{BASE_URL}/v1/genre/{id}");
        let resp = self.http.get(&url).send().await.map_err(|e| e.to_string())?;
        let root: Value = resp.json().await.map_err(|e| e.to_string())?;

        let title = root
            .get("title")
            .and_then(|t| t.as_str())
            .unwrap_or(id)
            .to_string();
        let subtitle = root
            .get("subtitle")
            .and_then(|s| s.as_str())
            .map(|s| s.to_string());

        let mut sections = Vec::new();
        if let Some(sec_arr) = root.get("sections").and_then(|s| s.as_array()) {
            for sec in sec_arr {
                let sec_title = sec
                    .get("title")
                    .and_then(|t| t.as_str())
                    .unwrap_or("")
                    .to_string();
                let mut items = Vec::new();
                if let Some(it_arr) = sec.get("items").and_then(|i| i.as_array()) {
                    for it in it_arr {
                        let href = it.get("href").and_then(|h| h.as_str()).unwrap_or("");
                        let pid = href
                            .rsplit('/')
                            .next()
                            .unwrap_or("")
                            .rsplit(':')
                            .next()
                            .unwrap_or("")
                            .to_string();
                        let it_title = it
                            .get("title")
                            .and_then(|t| t.as_str())
                            .unwrap_or("")
                            .to_string();
                        if pid.is_empty() || it_title.is_empty() {
                            continue;
                        }
                        items.push(GenrePlaylistItem {
                            id: pid,
                            title: it_title,
                            description: it
                                .get("description")
                                .and_then(|d| d.as_str())
                                .map(|s| s.to_string()),
                            image_url: it
                                .get("image_url")
                                .and_then(|i| i.as_str())
                                .map(normalize_spotify_image),
                        });
                    }
                }
                if !items.is_empty() {
                    sections.push(GenreSection {
                        title: sec_title,
                        items,
                    });
                }
            }
        }

        Ok(GenrePage {
            id: id.to_string(),
            title,
            subtitle,
            sections,
        })
    }

    pub async fn get_artist(&self, raw_id_or_name: &str) -> Result<ArtistDetail, String> {
        let cleaned = normalize_id(raw_id_or_name);
        let resolved_id = if is_spotify_catalog_id(&cleaned) {
            cleaned
        } else {
            let sr = self.search(raw_id_or_name, 5, 0).await?;
            sr.artists
                .first()
                .map(|a| a.id.clone())
                .or_else(|| {
                    sr.tracks
                        .first()
                        .and_then(|t| t.artist_ids.first().cloned())
                })
                .ok_or_else(|| format!("Artis tidak ditemukan: {raw_id_or_name}"))?
        };

        let url = format!("{BASE_URL}/v1/artist/{resolved_id}?limit=100");
        let resp = self.http.get(&url).send().await.map_err(|e| e.to_string())?;
        let root: Value = resp.json().await.map_err(|e| e.to_string())?;
        let union = root
            .get("artistUnion")
            .ok_or_else(|| "Data artis tidak ditemukan".to_string())?;

        let name = union
            .pointer("/profile/name")
            .and_then(|n| n.as_str())
            .unwrap_or("Unknown Artist")
            .to_string();
        let verified = union
            .pointer("/profile/verified")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let biography = union
            .pointer("/profile/biography/text")
            .and_then(|b| b.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let image = best_image_from_group(union.pointer("/visuals/avatarImage"));
        let mut gallery = Vec::new();
        if let Some(g_items) = union
            .pointer("/visuals/gallery/items")
            .and_then(|i| i.as_array())
        {
            for g in g_items {
                if let Some(img) = best_image_from_group(Some(g)) {
                    gallery.push(img);
                }
            }
        }
        let banner = best_image_from_group(union.get("headerImage"))
            .or_else(|| best_image_from_group(union.pointer("/visuals/headerImage")))
            .or_else(|| gallery.first().cloned());

        let monthly_listeners = union
            .pointer("/stats/monthlyListeners")
            .and_then(|m| m.as_i64());
        let followers = union.pointer("/stats/followers").and_then(|f| f.as_i64());
        let world_rank = union
            .pointer("/stats/worldRank")
            .and_then(|w| w.as_i64())
            .map(|w| w as i32)
            .filter(|&w| w > 0);

        let mut top_cities = Vec::new();
        if let Some(c_arr) = union
            .pointer("/stats/topCities/items")
            .and_then(|i| i.as_array())
        {
            for c in c_arr {
                if let Some(city) = c.get("city").and_then(|s| s.as_str()) {
                    top_cities.push(TopCity {
                        city: city.to_string(),
                        country: c
                            .get("country")
                            .and_then(|s| s.as_str())
                            .unwrap_or("")
                            .to_string(),
                        region: c
                            .get("region")
                            .and_then(|s| s.as_str())
                            .map(|s| s.to_string()),
                        number_of_listeners: c
                            .get("numberOfListeners")
                            .and_then(|n| n.as_i64())
                            .unwrap_or(0),
                    });
                }
            }
        }

        let mut external_links = Vec::new();
        if let Some(l_arr) = union
            .pointer("/profile/externalLinks/items")
            .and_then(|i| i.as_array())
        {
            for l in l_arr {
                if let Some(u) = l.get("url").and_then(|s| s.as_str()) {
                    external_links.push(ExternalLink {
                        name: l
                            .get("name")
                            .and_then(|s| s.as_str())
                            .unwrap_or("LINK")
                            .to_string(),
                        url: u.to_string(),
                    });
                }
            }
        }

        let pinned_pick = union.pointer("/profile/pinnedItem").and_then(|pin| {
            let inner = pin.pointer("/itemV2/data");
            let title = pin
                .get("title")
                .and_then(|s| s.as_str())
                .or_else(|| inner.and_then(|i| i.get("name")).and_then(|s| s.as_str()))
                .or_else(|| inner.and_then(|i| i.get("title")).and_then(|s| s.as_str()))?;
            let uri = pin
                .get("uri")
                .and_then(|s| s.as_str())
                .or_else(|| inner.and_then(|i| i.get("uri")).and_then(|s| s.as_str()));
            let bg_img = best_image_from_group(pin.get("backgroundImageV2"))
                .or_else(|| best_image_from_group(pin.get("backgroundImage")));
            let img = best_image_from_group(pin.get("thumbnailImage"))
                .or_else(|| best_image_from_group(inner.and_then(|i| i.get("coverArt"))))
                .or_else(|| bg_img.clone());
            Some(PinnedPick {
                title: title.to_string(),
                subtitle: pin
                    .get("subtitle")
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string()),
                comment: pin
                    .get("comment")
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string()),
                r#type: pin
                    .get("type")
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string()),
                id: uri.map(normalize_id),
                image: img,
                background_image: bg_img,
            })
        });

        let mut top_tracks = Vec::new();
        if let Some(tt_arr) = union
            .pointer("/discography/topTracks/items")
            .and_then(|i| i.as_array())
        {
            for item in tt_arr {
                if let Some(t_dto) = item.get("track") {
                    if let Some(t) = parse_track_dto(t_dto, None, image.as_deref()) {
                        top_tracks.push(t);
                    }
                }
            }
        }

        let mut albums = Vec::new();
        if let Some(al_arr) = union
            .pointer("/discography/albums/items")
            .and_then(|i| i.as_array())
        {
            for rg in al_arr {
                if let Some(rel) = rg
                    .pointer("/releases/items/0")
                    .and_then(|r| parse_album_union_summary(r, &name, "Album"))
                {
                    albums.push(rel);
                }
            }
        }

        let mut singles_and_eps = Vec::new();
        if let Some(sg_arr) = union
            .pointer("/discography/singles/items")
            .and_then(|i| i.as_array())
        {
            for rg in sg_arr {
                if let Some(rel) = rg
                    .pointer("/releases/items/0")
                    .and_then(|r| parse_album_union_summary(r, &name, "Single"))
                {
                    singles_and_eps.push(rel);
                }
            }
        }

        let mut similar_artists = Vec::new();
        if let Some(rel_arr) = union
            .pointer("/relatedContent/relatedArtists/items")
            .and_then(|i| i.as_array())
        {
            for r in rel_arr {
                let sid = r
                    .get("id")
                    .and_then(|s| s.as_str())
                    .map(|s| s.to_string())
                    .or_else(|| r.get("uri").and_then(|u| u.as_str()).map(normalize_id))
                    .unwrap_or_default();
                let sname = r
                    .pointer("/profile/name")
                    .and_then(|s| s.as_str())
                    .unwrap_or("")
                    .to_string();
                if sid.is_empty() || sname.is_empty() {
                    continue;
                }
                let simg = best_image_from_group(r.pointer("/visuals/avatarImage"));
                similar_artists.push(ArtistSummary {
                    id: sid.clone(),
                    name: sname,
                    image: simg,
                    subscribers: None,
                    channel_id: Some(sid),
                });
            }
        }

        Ok(ArtistDetail {
            id: resolved_id,
            name,
            image,
            banner,
            gallery,
            verified,
            monthly_listeners,
            followers,
            world_rank,
            biography,
            top_tracks,
            albums,
            singles_and_eps,
            similar_artists,
            top_cities,
            external_links,
            pinned_pick,
        })
    }

    pub async fn get_album(&self, album_id: &str) -> Result<AlbumDetail, String> {
        let id = normalize_id(album_id);
        let url = format!("{BASE_URL}/v1/album/{id}");
        let resp = self.http.get(&url).send().await.map_err(|e| e.to_string())?;
        let root: Value = resp.json().await.map_err(|e| e.to_string())?;
        let union = root
            .get("albumUnion")
            .ok_or_else(|| "Album tidak ditemukan".to_string())?;

        let title = union
            .get("name")
            .and_then(|s| s.as_str())
            .unwrap_or("Unknown Album")
            .to_string();
        let cover = best_image_from_group(union.get("coverArt"));
        let year = union
            .pointer("/date/year")
            .and_then(|y| y.as_i64())
            .map(|y| y.to_string());
        let label = union
            .get("label")
            .and_then(|l| l.as_str())
            .map(|s| s.to_string());

        let first_artist = union.pointer("/artists/items/0");
        let artist = first_artist
            .and_then(|a| a.pointer("/profile/name"))
            .and_then(|s| s.as_str())
            .unwrap_or("Unknown Artist")
            .to_string();
        let artist_id = first_artist
            .and_then(|a| a.get("id").or_else(|| a.get("uri")))
            .and_then(|s| s.as_str())
            .map(normalize_id);

        let mut tracks = Vec::new();
        if let Some(items) = union.pointer("/tracksV2/items").and_then(|i| i.as_array()) {
            for item in items {
                if let Some(t_dto) = item.get("track") {
                    if let Some(mut t) = parse_track_dto(t_dto, Some(&title), cover.as_deref()) {
                        t.album_id = Some(id.clone());
                        tracks.push(t);
                    }
                }
            }
        }

        Ok(AlbumDetail {
            id,
            title,
            artist,
            artist_id,
            year,
            label,
            image: cover,
            tracks,
        })
    }

    pub async fn get_playlist(&self, playlist_id: &str) -> Result<PlaylistDetail, String> {
        let id = normalize_id(playlist_id);
        let url = format!("{BASE_URL}/v1/playlist/{id}");
        let resp = self.http.get(&url).send().await.map_err(|e| e.to_string())?;
        let root: Value = resp.json().await.map_err(|e| e.to_string())?;
        let pl = root
            .get("playlistV2")
            .ok_or_else(|| "Playlist tidak ditemukan".to_string())?;

        let name = pl
            .get("name")
            .and_then(|s| s.as_str())
            .unwrap_or("Playlist")
            .to_string();
        let description = pl
            .get("description")
            .and_then(|s| s.as_str())
            .map(strip_html_tags)
            .filter(|s| !s.is_empty());
        let owner = pl
            .pointer("/ownerV2/data/name")
            .or_else(|| pl.pointer("/ownerV2/data/username"))
            .and_then(|s| s.as_str())
            .map(|s| s.to_string());
        let followers = pl.get("followers").and_then(|f| f.as_i64());

        let mut tracks = Vec::new();
        if let Some(items) = pl.pointer("/content/items").and_then(|i| i.as_array()) {
            for item in items {
                if let Some(t_dto) = item.pointer("/itemV2/data") {
                    if let Some(t) = parse_track_dto(t_dto, None, None) {
                        tracks.push(t);
                    }
                }
            }
        }

        let image = best_image_from_group(pl.pointer("/images/items/0"))
            .or_else(|| tracks.iter().find_map(|t| t.image.clone()));

        Ok(PlaylistDetail {
            id,
            name,
            description,
            owner,
            image,
            followers,
            tracks,
        })
    }

    pub async fn get_credits(&self, track: &Track) -> TrackCredits {
        let tid = normalize_id(&track.id);
        if is_spotify_catalog_id(&tid) {
            if let Some(c) = self.fetch_spotify_credits(&tid, &track.title).await {
                if !c.roles.is_empty() {
                    return c;
                }
            }
        }
        // Fallback: search Spotify by title + artist
        if let Ok(sr) = self
            .search(&format!("{} {}", track.title, track.artist), 1, 0)
            .await
        {
            if let Some(first) = sr.tracks.first() {
                if let Some(c) = self.fetch_spotify_credits(&first.id, &track.title).await {
                    if !c.roles.is_empty() {
                        return c;
                    }
                }
            }
        }

        TrackCredits {
            track_id: track.id.clone(),
            title: track.title.clone(),
            roles: vec![CreditRole {
                title: "Performed by".to_string(),
                people: vec![CreditPerson {
                    name: track.artist.clone(),
                }],
            }],
            sources: vec!["Blexsy Metadata".to_string()],
        }
    }

    async fn fetch_spotify_credits(&self, spotify_id: &str, fallback_title: &str) -> Option<TrackCredits> {
        let url = format!("{BASE_URL}/v1/track/{spotify_id}/credits");
        let resp = self.http.get(&url).send().await.ok()?;
        let root: Value = resp.json().await.ok()?;
        let trait_obj = root.pointer("/trackUnion/creditsTrait")?;

        let mut role_map: Vec<(String, Vec<CreditPerson>)> = Vec::new();
        if let Some(contribs) = trait_obj
            .pointer("/contributors/items")
            .and_then(|i| i.as_array())
        {
            for c in contribs {
                let name = c.get("name").and_then(|s| s.as_str()).unwrap_or("").trim();
                if name.is_empty() {
                    continue;
                }
                let role_title = c
                    .pointer("/roleGroup/name")
                    .or_else(|| c.get("role"))
                    .and_then(|s| s.as_str())
                    .unwrap_or("Contributors")
                    .trim()
                    .to_string();

                if let Some(existing) = role_map.iter_mut().find(|(r, _)| r == &role_title) {
                    if !existing.1.iter().any(|p| p.name == name) {
                        existing.1.push(CreditPerson {
                            name: name.to_string(),
                        });
                    }
                } else {
                    role_map.push((
                        role_title,
                        vec![CreditPerson {
                            name: name.to_string(),
                        }],
                    ));
                }
            }
        }

        let roles: Vec<CreditRole> = role_map
            .into_iter()
            .map(|(title, people)| CreditRole { title, people })
            .collect();

        let mut sources = Vec::new();
        if let Some(src_arr) = trait_obj.pointer("/sources/items").and_then(|i| i.as_array()) {
            for s in src_arr {
                if let Some(n) = s.get("name").and_then(|v| v.as_str()) {
                    if !n.trim().is_empty() {
                        sources.push(n.trim().to_string());
                    }
                }
            }
        }

        Some(TrackCredits {
            track_id: spotify_id.to_string(),
            title: fallback_title.to_string(),
            roles,
            sources,
        })
    }
}

/// Parses one `seoRecommendedTrack.items[]` entry (nested Spotify GraphQL shape)
/// into a flat catalog Track.
fn parse_graphql_track(v: &Value) -> Option<Track> {
    let data = v.get("data")?;
    if data.get("__typename").and_then(|t| t.as_str()) != Some("Track") {
        return None;
    }
    let id = data.get("id").and_then(|s| s.as_str())?.to_string();
    if !is_spotify_catalog_id(&id) {
        return None;
    }
    let title = data
        .get("name")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    if title.is_empty() {
        return None;
    }
    let mut artist_names = Vec::new();
    let mut artist_ids = Vec::new();
    if let Some(items) = data.pointer("/artists/items").and_then(|a| a.as_array()) {
        for a in items {
            if let Some(name) = a.pointer("/profile/name").and_then(|n| n.as_str()) {
                artist_names.push(name.to_string());
            }
            if let Some(aid) = a.get("id").and_then(|s| s.as_str()) {
                artist_ids.push(aid.to_string());
            }
        }
    }
    let image = data
        .pointer("/albumOfTrack/coverArt/sources")
        .and_then(|s| s.as_array())
        .and_then(|arr| {
            arr.iter()
                .rev()
                .find_map(|s| s.get("url").and_then(|u| u.as_str()))
        })
        .map(normalize_spotify_image);
    let duration_ms = data
        .pointer("/duration/totalMilliseconds")
        .and_then(|d| d.as_i64());
    let is_playable = data
        .pointer("/playability/playable")
        .and_then(|p| p.as_bool())
        .unwrap_or(true);
    Some(Track {
        id,
        title,
        artist: if artist_names.is_empty() {
            "Unknown Artist".to_string()
        } else {
            artist_names.join(", ")
        },
        album: String::new(),
        duration_ms,
        image,
        artist_ids,
        is_playable,
        ..Default::default()
    })
}

fn parse_spotify_flat_track(v: &Value) -> Option<Track> {
    let id = v.get("id")?.as_str()?.to_string();
    let title = v.get("name")?.as_str()?.to_string();
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let artists: Vec<String> = v
        .get("artists")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    let artist = if artists.is_empty() {
        "Unknown Artist".to_string()
    } else {
        artists.join(", ")
    };
    let artist_ids: Vec<String> = v
        .get("artistIds")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    let album = v
        .get("album")
        .and_then(|s| s.as_str())
        .unwrap_or("")
        .to_string();
    let duration_ms = v.get("duration_ms").and_then(|d| d.as_i64());
    let image = v
        .get("image")
        .and_then(|s| s.as_str())
        .map(normalize_spotify_image);
    let is_playable = v
        .get("playable")
        .and_then(|b| b.as_bool())
        .unwrap_or(true);

    Some(Track {
        id,
        title,
        artist,
        album,
        duration_ms,
        image,
        artist_ids,
        is_playable,
        ..Default::default()
    })
}

fn parse_spotify_flat_artist(v: &Value) -> Option<ArtistSummary> {
    let id = v.get("id")?.as_str()?.to_string();
    let name = v.get("name")?.as_str()?.to_string();
    if id.is_empty() || name.is_empty() {
        return None;
    }
    let image = v
        .get("image")
        .and_then(|s| s.as_str())
        .map(normalize_spotify_image);
    Some(ArtistSummary {
        id: id.clone(),
        name,
        image,
        subscribers: None,
        channel_id: Some(id),
    })
}

fn parse_spotify_flat_album(v: &Value) -> Option<AlbumSummary> {
    let id = v.get("id")?.as_str()?.to_string();
    let title = v.get("name")?.as_str()?.to_string();
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let artists: Vec<String> = v
        .get("artists")
        .and_then(|a| a.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default();
    let year = v.get("year").and_then(|y| y.as_i64()).map(|y| y.to_string());
    let image = v
        .get("image")
        .and_then(|s| s.as_str())
        .map(normalize_spotify_image);

    Some(AlbumSummary {
        id,
        title,
        artist: artists.join(", "),
        year,
        image,
        r#type: "Album".to_string(),
    })
}

fn parse_track_dto(
    dto: &Value,
    fallback_album: Option<&str>,
    fallback_cover: Option<&str>,
) -> Option<Track> {
    let title = dto.get("name")?.as_str()?.to_string();
    if title.is_empty() {
        return None;
    }
    let id = dto
        .get("id")
        .and_then(|s| s.as_str())
        .map(|s| s.to_string())
        .or_else(|| dto.get("uri").and_then(|u| u.as_str()).map(normalize_id))?;

    let mut artist_names = Vec::new();
    let mut artist_ids = Vec::new();

    let artist_items = dto
        .pointer("/artists/items")
        .and_then(|i| i.as_array())
        .cloned()
        .unwrap_or_else(|| {
            let mut combined = Vec::new();
            if let Some(a1) = dto.pointer("/firstArtist/items").and_then(|i| i.as_array()) {
                combined.extend(a1.iter().cloned());
            }
            if let Some(a2) = dto.pointer("/otherArtists/items").and_then(|i| i.as_array()) {
                combined.extend(a2.iter().cloned());
            }
            combined
        });

    for a in artist_items {
        if let Some(n) = a.pointer("/profile/name").and_then(|s| s.as_str()) {
            if !n.is_empty() {
                artist_names.push(n.to_string());
                if let Some(aid) = a
                    .get("id")
                    .or_else(|| a.get("uri"))
                    .and_then(|s| s.as_str())
                {
                    artist_ids.push(normalize_id(aid));
                }
            }
        }
    }

    let artist = if artist_names.is_empty() {
        "Unknown Artist".to_string()
    } else {
        artist_names.join(", ")
    };

    let album = dto
        .pointer("/albumOfTrack/name")
        .and_then(|s| s.as_str())
        .or(fallback_album)
        .unwrap_or("")
        .to_string();
    let album_id = dto
        .pointer("/albumOfTrack/id")
        .or_else(|| dto.pointer("/albumOfTrack/uri"))
        .and_then(|s| s.as_str())
        .map(normalize_id);
    let image = best_image_from_group(dto.pointer("/albumOfTrack/coverArt"))
        .or_else(|| fallback_cover.map(normalize_spotify_image));
    let duration_ms = dto
        .pointer("/duration/totalMilliseconds")
        .or_else(|| dto.pointer("/trackDuration/totalMilliseconds"))
        .and_then(|d| d.as_i64());
    let is_playable = dto
        .pointer("/playability/playable")
        .and_then(|b| b.as_bool())
        .unwrap_or(true);

    Some(Track {
        id,
        title,
        artist,
        album,
        album_id,
        artist_ids,
        duration_ms,
        image,
        is_playable,
        ..Default::default()
    })
}

fn parse_album_union_summary(
    dto: &Value,
    fallback_artist: &str,
    default_type: &str,
) -> Option<AlbumSummary> {
    let title = dto.get("name")?.as_str()?.to_string();
    let id = dto
        .get("id")
        .or_else(|| dto.get("uri"))
        .and_then(|s| s.as_str())
        .map(normalize_id)?;
    let image = best_image_from_group(dto.get("coverArt"));
    let year = dto
        .pointer("/date/year")
        .and_then(|y| y.as_i64())
        .map(|y| y.to_string());
    let r#type = dto
        .get("type")
        .and_then(|t| t.as_str())
        .unwrap_or(default_type)
        .to_string();

    Some(AlbumSummary {
        id,
        title,
        artist: fallback_artist.to_string(),
        year,
        image,
        r#type,
    })
}

fn best_image_from_group(group: Option<&Value>) -> Option<String> {
    let g = group?;
    let sources = g
        .get("sources")
        .and_then(|s| s.as_array())
        .or_else(|| g.pointer("/data/sources").and_then(|s| s.as_array()))?;
    let best = sources
        .iter()
        .max_by_key(|s| {
            s.get("width")
                .or_else(|| s.get("maxWidth"))
                .and_then(|w| w.as_i64())
                .unwrap_or(0)
        })
        .or_else(|| sources.first())?;
    let url = best.get("url")?.as_str()?;
    Some(normalize_spotify_image(url))
}

pub fn normalize_spotify_image(url: &str) -> String {
    let trimmed = url.trim();
    if let Some(hash) = trimmed.strip_prefix("spotify:image:") {
        return format!("https://i.scdn.co/image/{hash}");
    }
    trimmed.to_string()
}

pub fn normalize_id(raw: &str) -> String {
    raw.trim()
        .rsplit(':')
        .next()
        .unwrap_or(raw.trim())
        .to_string()
}

pub fn is_spotify_catalog_id(id: &str) -> bool {
    id.len() == 22 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

fn strip_html_tags(raw: &str) -> String {
    if let Ok(re) = regex::Regex::new(r"<[^>]+>") {
        re.replace_all(raw, "")
            .replace("&amp;", "&")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&apos;", "'")
            .trim()
            .to_string()
    } else {
        raw.trim().to_string()
    }
}
