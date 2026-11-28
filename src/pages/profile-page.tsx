import { useState } from "react";
import { Disc3, Heart, Library, ListMusic } from "lucide-react";
import type { LibrarySnapshot, Track } from "@/types";

export function buildNotionistsAvatarUrl(seed: string): string {
  const safeSeed = seed.trim() || "Blexsy Listener";
  return `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(safeSeed)}&backgroundColor=b6e3f4,c0aede,d1d4f9,c5e1a5,ffd5dc`;
}

interface ProfilePageProps {
  library: LibrarySnapshot;
  profileName?: string;
  currentTrack?: Track | null;
  downloadsCount?: number;
  onUpdateProfileName?: (name: string) => void;
  onOpenLibrary?: () => void;
}

export function ProfilePage({
  library,
  profileName = "Blexsy Listener",
  currentTrack = null,
  downloadsCount = 0,
  onUpdateProfileName,
  onOpenLibrary,
}: ProfilePageProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(profileName);

  const activeName = isEditing ? draftName : profileName;
  const avatarUrl = buildNotionistsAvatarUrl(activeName);
  const bannerImage = currentTrack?.image || library.recent[0]?.image || library.favorites[0]?.image || null;
  const totalPlays = Object.values(library.counts).reduce((a, b) => a + b, 0);

  const openEdit = () => {
    setDraftName(profileName);
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setDraftName(profileName);
    setIsEditing(false);
  };

  const saveEdit = () => {
    const cleaned = draftName.trim().slice(0, 48) || "Blexsy Listener";
    onUpdateProfileName?.(cleaned);
    setDraftName(cleaned);
    setIsEditing(false);
  };

  const stats = [
    { label: "Diputar", val: totalPlays, icon: Disc3, tone: "gold" },
    { label: "Disukai", val: library.favorites.length, icon: Heart, tone: "blue" },
    { label: "Playlist", val: library.playlists.length, icon: ListMusic, tone: "purple" },
  ] as const;

  return (
    <div className="profile-stage">
      <section className="profile-card" aria-label="Kartu Profil">
        {/* Top Blurred Banner */}
        <div className="profile-card-banner">
          {bannerImage ? (
            <img src={bannerImage} alt="" className="profile-card-banner-img" />
          ) : null}
          <div className="profile-card-banner-tint" />
        </div>

        {/* Overlapping Avatar + Plan Pill */}
        <div className="profile-card-overlap">
          <div className="profile-card-avatar-wrap">
            <img
              src={avatarUrl}
              alt={profileName}
              className="profile-card-avatar"
            />
            <span className="profile-card-online-dot" aria-hidden="true" />
          </div>

          <div className="profile-card-plan-pill" title="Paket aktif: Ultra Pro Max">
            <img src="/icon.png" alt="" className="profile-card-plan-icon" />
            <span>Ultra Pro Max</span>
          </div>
        </div>

        {/* Identity Row */}
        <div className="profile-card-identity">
          <div className="profile-card-identity-text">
            {isEditing ? (
              <input
                type="text"
                className="profile-card-name-input"
                value={draftName}
                maxLength={48}
                placeholder="Nama tampilan"
                aria-label="Nama profil"
                autoFocus
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveEdit();
                  if (e.key === "Escape") cancelEdit();
                }}
              />
            ) : (
              <h1 className="profile-card-name" onClick={openEdit} title="Klik untuk ubah nama">
                {profileName}
              </h1>
            )}
            <div className="profile-card-subtitle">
              {library.followed_artists.length} Artis Diikuti • {downloadsCount} Unduhan
            </div>
          </div>

          {onOpenLibrary && (
            <button
              type="button"
              className="profile-card-circle-btn"
              onClick={onOpenLibrary}
              title="Buka Koleksi Kamu"
              aria-label="Buka Koleksi Kamu"
            >
              <Library size={16} />
            </button>
          )}
        </div>

        {/* 3-Column Stats Pill */}
        <div className="profile-card-stats" aria-label="Statistik mendengarkan">
          {stats.map(({ label, val, icon: Icon, tone }) => (
            <div key={label} className="profile-card-stat">
              <div className="profile-card-stat-top">
                <Icon size={15} className={`profile-card-stat-icon ${tone}`} />
                <span className="profile-card-stat-val mono">{val}</span>
              </div>
              <span className="profile-card-stat-label">{label}</span>
            </div>
          ))}
        </div>

        {/* Bottom Primary Pill Action */}
        {isEditing ? (
          <div className="profile-card-edit-actions">
            <button
              type="button"
              className="profile-card-cta"
              onClick={saveEdit}
            >
              Simpan Nama
            </button>
            <button
              type="button"
              className="profile-card-cta-secondary"
              onClick={cancelEdit}
            >
              Batal
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="profile-card-cta"
            onClick={openEdit}
            aria-label="Edit Profil"
          >
            Edit Profil
          </button>
        )}
      </section>
    </div>
  );
}
