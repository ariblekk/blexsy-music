import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  BarChart3,
  Camera,
  Check,
  Cloud,
  Disc3,
  Heart,
  KeyRound,
  Laptop,
  Library,
  ListMusic,
  LogOut,
  Pencil,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import {
  formatRelativeUnixTime,
  resolveAccountAvatarUrl,
} from "@/lib/account-sync";
import type {
  AccountDevice,
  AccountPlayerSnapshot,
  AccountSessionView,
  AccountStats,
  LibrarySnapshot,
  Track,
} from "@/types";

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
  onUpdateProfileAvatarSeed?: (seed: string | null) => Promise<void>;
  onUploadProfileAvatar?: (base64Data: string) => Promise<void>;
  onDeleteProfileAvatar?: () => Promise<void>;
  onOpenLibrary?: () => void;
  accountSession?: AccountSessionView | null;
  accountStats?: AccountStats | null;
  defaultDeviceName?: string;
  accountDevices?: AccountDevice[];
  accountPlayer?: AccountPlayerSnapshot | null;
  isAccountSyncing?: boolean;
  onAccountLogin?: (username: string, password: string, deviceName: string) => Promise<void>;
  onAccountRegister?: (
    username: string,
    password: string,
    deviceName: string,
    displayName?: string
  ) => Promise<void>;
  onAccountLogout?: () => Promise<void>;
  onAccountSync?: () => Promise<void>;
  onAccountRefreshDevices?: () => Promise<void>;
  onAccountResumeHere?: () => Promise<void>;
  onAccountTransferDevice?: (deviceId: string) => Promise<void>;
  onAccountSendCommand?: (commandType: string, value?: unknown) => Promise<void>;
  onAccountRenameDevice?: (deviceId: string, name: string) => Promise<void>;
  onAccountRevokeDevice?: (deviceId: string) => Promise<void>;
  onAccountChangePassword?: (
    currentPassword: string,
    newPassword: string,
    revokeOtherSessions: boolean
  ) => Promise<void>;
  onAccountDeleteAccount?: (password: string) => Promise<void>;
  onPlayTrack?: (track: Track, contextList?: Track[], title?: string | null) => void;
}

export function ProfilePage({
  library,
  profileName = "Blexsy Listener",
  currentTrack = null,
  downloadsCount = 0,
  onUpdateProfileName,
  onUpdateProfileAvatarSeed,
  onUploadProfileAvatar,
  onDeleteProfileAvatar,
  onOpenLibrary,
  accountSession = null,
  accountStats = null,
  defaultDeviceName = "Blexsy Desktop",
  accountDevices = [],
  accountPlayer = null,
  isAccountSyncing = false,
  onAccountLogin,
  onAccountRegister,
  onAccountLogout,
  onAccountSync,
  onAccountRefreshDevices,
  onAccountTransferDevice,
  onAccountRenameDevice,
  onAccountRevokeDevice,
  onAccountChangePassword,
  onAccountDeleteAccount,
  onPlayTrack,
}: ProfilePageProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(profileName);
  const [draftSeed, setDraftSeed] = useState(accountSession?.avatarSeed || "");
  const [editError, setEditError] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [registerDisplayName, setRegisterDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  // Device rename inline state
  const [renamingDeviceId, setRenamingDeviceId] = useState<string | null>(null);
  const [renamingDeviceDraft, setRenamingDeviceDraft] = useState("");

  // Account security section state
  const [showSecurity, setShowSecurity] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [deletePwd, setDeletePwd] = useState("");
  const [securityMsg, setSecurityMsg] = useState<string | null>(null);
  const [isSubmittingSec, setIsSubmittingSec] = useState(false);

  const activeName = isEditing ? draftName : profileName;
  const previewSession: AccountSessionView | null = accountSession
    ? {
        ...accountSession,
        avatarSeed: isEditing ? draftSeed.trim() || null : accountSession.avatarSeed,
      }
    : null;
  const avatarUrl = previewSession
    ? resolveAccountAvatarUrl(previewSession, activeName)
    : buildNotionistsAvatarUrl(activeName);
  const bannerImage = currentTrack?.image || library.recent[0]?.image || library.favorites[0]?.image || null;
  const localPlays = Object.values(library.counts).reduce((a, b) => a + b, 0);
  const totalPlays = Math.max(localPlays, accountStats?.totalPlays ?? 0);

  const openEdit = () => {
    setDraftName(profileName);
    setDraftSeed(accountSession?.avatarSeed || "");
    setEditError(null);
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setDraftName(profileName);
    setDraftSeed(accountSession?.avatarSeed || "");
    setEditError(null);
    setIsEditing(false);
  };

  const saveEdit = async () => {
    const cleaned = draftName.trim().slice(0, 100) || "Blexsy Listener";
    onUpdateProfileName?.(cleaned);
    setDraftName(cleaned);
    if (accountSession && onUpdateProfileAvatarSeed) {
      const nextSeed = draftSeed.trim() || null;
      if (nextSeed !== (accountSession.avatarSeed || null)) {
        await onUpdateProfileAvatarSeed(nextSeed).catch(() => {});
      }
    }
    setIsEditing(false);
  };

  const handleAvatarFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onUploadProfileAvatar) return;
    if (file.size > 2 * 1024 * 1024) {
      setEditError("Ukuran gambar avatar maksimal 2 MiB (PNG/JPEG/WebP).");
      return;
    }
    setEditError(null);
    setIsUploadingAvatar(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (typeof reader.result === "string") {
          await onUploadProfileAvatar(reader.result);
        }
      } finally {
        setIsUploadingAvatar(false);
      }
    };
    reader.onerror = () => setIsUploadingAvatar(false);
    reader.readAsDataURL(file);
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const u = username.trim();
    const dev = deviceName.trim() || defaultDeviceName;
    const displayName = registerDisplayName.trim();
    if (u.length < 3 || u.length > 32 || !/^[a-zA-Z0-9_]+$/.test(u)) {
      setAuthError("Username harus 3–32 karakter (huruf, angka, atau underscore _).");
      return;
    }
    if (password.length < 12 || password.length > 128) {
      setAuthError("Password minimal 12 karakter (maks 128).");
      return;
    }
    if (authMode === "register" && displayName && new TextEncoder().encode(displayName).length > 100) {
      setAuthError("Nama tampilan maksimal 100 byte UTF-8.");
      return;
    }
    setAuthError(null);
    setIsSubmittingAuth(true);
    try {
      if (authMode === "register") {
        await onAccountRegister?.(u, password, dev, displayName || undefined);
      } else {
        await onAccountLogin?.(u, password, dev);
      }
      setPassword("");
    } catch (err) {
      setAuthError(String(err));
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleChangePwdSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onAccountChangePassword) return;
    if (newPwd.length < 12 || newPwd.length > 128) {
      setSecurityMsg("Password baru harus 12–128 karakter.");
      return;
    }
    setIsSubmittingSec(true);
    setSecurityMsg(null);
    try {
      await onAccountChangePassword(curPwd, newPwd, revokeOthers);
      setCurPwd("");
      setNewPwd("");
      setSecurityMsg("Password berhasil diperbarui.");
    } catch (err) {
      setSecurityMsg(String(err));
    } finally {
      setIsSubmittingSec(false);
    }
  };

  const handleDeleteAccountSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onAccountDeleteAccount || !deletePwd) return;
    setIsSubmittingSec(true);
    setSecurityMsg(null);
    try {
      await onAccountDeleteAccount(deletePwd);
      setDeletePwd("");
    } catch (err) {
      setSecurityMsg(String(err));
    } finally {
      setIsSubmittingSec(false);
    }
  };

  const stats = [
    { label: "Diputar", val: totalPlays, icon: Disc3, tone: "gold" },
    { label: "Disukai", val: library.favorites.length, icon: Heart, tone: "blue" },
    { label: "Playlist", val: library.playlists.length, icon: ListMusic, tone: "purple" },
  ] as const;

  const showAccountSection = Boolean(onAccountLogin || onAccountRegister || accountSession);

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

        {/* Overlapping Avatar + Plan Pill & Edit Icon */}
        <div className="profile-card-overlap">
          <div className="profile-card-avatar-wrap">
            <img
              src={avatarUrl}
              alt={profileName}
              className="profile-card-avatar"
            />
            <span className="profile-card-online-dot" aria-hidden="true" />
          </div>

          <div className="profile-card-overlap-right">
            <div className="profile-card-plan-pill" title="Paket aktif: Ultra Pro Max">
              <img src="/icon.png" alt="" className="profile-card-plan-icon" />
              <span>Ultra Pro Max</span>
            </div>
            <button
              type="button"
              className="profile-card-edit-icon-btn"
              onClick={openEdit}
              title="Edit Profil"
              aria-label="Edit Profil"
            >
              <Pencil size={15} />
            </button>
          </div>
        </div>

        {/* Identity Row */}
        <div className="profile-card-identity">
          <div className="profile-card-identity-text">
            <h1 className="profile-card-name" onClick={openEdit} title="Klik untuk edit profil">
              {profileName}
            </h1>
            <div className="profile-card-subtitle">
              {accountSession ? `@${accountSession.username} • ` : ""}
              {library.followed_artists.length} Artis Diikuti • {library.saved_albums.length} Album • {downloadsCount} Unduhan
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

        {/* Spotifree-rs Cloud Account Section */}
        {showAccountSection && (
          <section className="profile-account-panel" aria-label="Akun Cloud Blexsy">
            {accountSession ? (
              <>
                <div className="profile-account-head">
                  <div className="profile-account-head-left">
                    <div className="profile-account-title">
                      <Cloud size={16} />
                      <span>Sinkronisasi Akun Aktif (Real-Time)</span>
                    </div>
                    <div className="profile-account-meta">
                      @{accountSession.username} • {accountSession.deviceName}
                    </div>
                  </div>
                  <div className="profile-account-actions">
                    <button
                      type="button"
                      className="profile-account-btn"
                      onClick={() => onAccountSync?.()}
                      disabled={isAccountSyncing}
                      aria-label="Sinkronkan Akun"
                    >
                      <RefreshCw size={14} className={isAccountSyncing ? "spin-icon" : ""} />
                      <span>{isAccountSyncing ? "Menyinkronkan..." : "Sinkronkan"}</span>
                    </button>
                    <button
                      type="button"
                      className="profile-account-btn danger"
                      onClick={() => onAccountLogout?.()}
                      aria-label="Keluar Akun"
                    >
                      <LogOut size={14} />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>

                {/* Global Cross-Device Listening Stats */}
                {accountStats && (accountStats.topTracks.length > 0 || accountStats.topArtists.length > 0) && (
                  <div className="profile-global-stats">
                    <div className="profile-devices-head">
                      <span className="profile-stats-heading">
                        <BarChart3 size={13} />
                        <span>Statistik Global ({accountStats.totalPlays} putaran)</span>
                      </span>
                    </div>
                    <div className="profile-global-stats-grid">
                      {accountStats.topTracks.length > 0 && (
                        <div className="profile-stats-col">
                          <div className="profile-stats-col-title">Lagu Teratas</div>
                          {accountStats.topTracks.slice(0, 5).map((item, i) => (
                            <button
                              key={`${item.track.id}-${i}`}
                              type="button"
                              className="profile-stat-row-item"
                              onClick={() =>
                                onPlayTrack?.(
                                  item.track,
                                  accountStats.topTracks.map((x) => x.track),
                                  "Lagu Teratas Global"
                                )
                              }
                            >
                              <span className="profile-stat-rank mono">{i + 1}</span>
                              <span className="profile-stat-text">
                                <strong>{item.track.title}</strong>
                                <small>{item.track.artist}</small>
                              </span>
                              <span className="profile-stat-count mono">{item.playCount}x</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {accountStats.topArtists.length > 0 && (
                        <div className="profile-stats-col">
                          <div className="profile-stats-col-title">Artis Teratas</div>
                          {accountStats.topArtists.slice(0, 5).map((art, i) => (
                            <div key={`${art.name}-${i}`} className="profile-stat-row-item static">
                              <span className="profile-stat-rank mono">{i + 1}</span>
                              <span className="profile-stat-text">
                                <strong>{art.name}</strong>
                              </span>
                              <span className="profile-stat-count mono">{art.playCount}x</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Devices List with Rename & Revoke */}
                <div className="profile-devices-block">
                  <div className="profile-devices-head">
                    <span>Perangkat Terhubung ({accountDevices.length})</span>
                    {onAccountRefreshDevices && (
                      <button
                        type="button"
                        className="profile-devices-refresh"
                        onClick={() => onAccountRefreshDevices()}
                        aria-label="Muat ulang perangkat"
                      >
                        <RefreshCw size={12} />
                        <span>Muat ulang</span>
                      </button>
                    )}
                  </div>
                  {accountDevices.length === 0 ? (
                    <div className="profile-devices-empty">Belum ada perangkat lain terdeteksi.</div>
                  ) : (
                    <div className="profile-devices-list">
                      {accountDevices.map((dev) => {
                        const isSelf = dev.id === accountSession.deviceId;
                        const isActivePlayer = dev.id === accountPlayer?.deviceId;
                        const isRenamingThis = renamingDeviceId === dev.id;
                        return (
                          <div key={dev.id} className="profile-device-item">
                            <div className="profile-device-left">
                              <span
                                className={`profile-device-dot ${dev.online ? "online" : ""}`}
                                aria-hidden="true"
                              />
                              <Laptop size={15} className="profile-device-icon" />
                              <div className="profile-device-text">
                                {isRenamingThis ? (
                                  <div className="profile-device-rename-row">
                                    <input
                                      type="text"
                                      value={renamingDeviceDraft}
                                      maxLength={80}
                                      className="profile-seed-input"
                                      onChange={(e) => setRenamingDeviceDraft(e.target.value)}
                                      onKeyDown={async (e) => {
                                        if (e.key === "Enter" && renamingDeviceDraft.trim()) {
                                          await onAccountRenameDevice?.(dev.id, renamingDeviceDraft.trim());
                                          setRenamingDeviceId(null);
                                        }
                                        if (e.key === "Escape") setRenamingDeviceId(null);
                                      }}
                                      autoFocus
                                    />
                                    <button
                                      type="button"
                                      className="profile-account-btn primary"
                                      onClick={async () => {
                                        if (!renamingDeviceDraft.trim()) return;
                                        await onAccountRenameDevice?.(dev.id, renamingDeviceDraft.trim());
                                        setRenamingDeviceId(null);
                                      }}
                                      aria-label="Simpan nama perangkat"
                                    >
                                      <Check size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      className="profile-account-btn"
                                      onClick={() => setRenamingDeviceId(null)}
                                      aria-label="Batal ubah nama"
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="profile-device-name">
                                    {dev.name}
                                    {isSelf && <span className="profile-device-badge">Perangkat ini</span>}
                                    {isActivePlayer && (
                                      <span className="profile-device-badge active">Aktif</span>
                                    )}
                                  </div>
                                )}
                                <div className="profile-device-sub">
                                  {dev.online ? "Online" : `Terakhir aktif ${formatRelativeUnixTime(dev.lastSeen)}`}
                                </div>
                              </div>
                            </div>
                            <div className="profile-device-actions">
                              {!isSelf && onAccountTransferDevice && (
                                <button
                                  type="button"
                                  className="profile-account-btn subtle"
                                  onClick={() => onAccountTransferDevice(dev.id)}
                                  aria-label={`Kirim pemutaran ke ${dev.name}`}
                                >
                                  <Send size={13} />
                                  <span>Alihkan</span>
                                </button>
                              )}
                              {onAccountRenameDevice && !isRenamingThis && (
                                <button
                                  type="button"
                                  className="profile-account-btn subtle"
                                  onClick={() => {
                                    setRenamingDeviceId(dev.id);
                                    setRenamingDeviceDraft(dev.name);
                                  }}
                                  title="Ubah nama perangkat"
                                  aria-label={`Ubah nama ${dev.name}`}
                                >
                                  <Pencil size={12} />
                                </button>
                              )}
                              {onAccountRevokeDevice && (
                                <button
                                  type="button"
                                  className="profile-account-btn danger"
                                  onClick={() => onAccountRevokeDevice(dev.id)}
                                  title={isSelf ? "Cabut sesi perangkat ini" : `Keluarkan ${dev.name}`}
                                  aria-label={`Keluarkan ${dev.name}`}
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Account Security: Change Password & Delete Account */}
                {(onAccountChangePassword || onAccountDeleteAccount) && (
                  <div className="profile-security-block">
                    <button
                      type="button"
                      className="profile-security-toggle"
                      onClick={() => {
                        setShowSecurity((v) => !v);
                        setSecurityMsg(null);
                      }}
                    >
                      <KeyRound size={14} />
                      <span>{showSecurity ? "Tutup Keamanan Akun" : "Keamanan Akun (Ganti Password / Hapus Akun)"}</span>
                    </button>

                    {showSecurity && (
                      <div className="profile-security-body">
                        {securityMsg && (
                          <div className="profile-auth-error" role="status">
                            {securityMsg}
                          </div>
                        )}
                        {onAccountChangePassword && (
                          <form className="profile-security-form" onSubmit={handleChangePwdSubmit}>
                            <div className="profile-stats-col-title">Ganti Password</div>
                            <div className="profile-auth-grid">
                              <label className="profile-auth-field">
                                <span>Password Saat Ini</span>
                                <input
                                  type="password"
                                  value={curPwd}
                                  onChange={(e) => setCurPwd(e.target.value)}
                                  required
                                />
                              </label>
                              <label className="profile-auth-field">
                                <span>Password Baru (min. 12 karakter)</span>
                                <input
                                  type="password"
                                  value={newPwd}
                                  onChange={(e) => setNewPwd(e.target.value)}
                                  minLength={12}
                                  maxLength={128}
                                  required
                                />
                              </label>
                            </div>
                            <label className="profile-security-check">
                              <input
                                type="checkbox"
                                checked={revokeOthers}
                                onChange={(e) => setRevokeOthers(e.target.checked)}
                              />
                              <span>Keluar dari semua perangkat lain</span>
                            </label>
                            <div>
                              <button
                                type="submit"
                                className="profile-account-btn primary"
                                disabled={isSubmittingSec}
                              >
                                Simpan Password Baru
                              </button>
                            </div>
                          </form>
                        )}

                        {onAccountDeleteAccount && (
                          <form className="profile-security-form danger" onSubmit={handleDeleteAccountSubmit}>
                            <div className="profile-stats-col-title danger">
                              <ShieldAlert size={13} />
                              <span>Hapus Akun Permanen</span>
                            </div>
                            <div className="profile-account-meta">
                              Semua playlist, lagu disukai, riwayat, avatar, dan sesi perangkat akan dihapus permanen.
                            </div>
                            <div className="profile-delete-row">
                              <input
                                type="password"
                                className="profile-seed-input"
                                placeholder="Konfirmasi password saat ini"
                                value={deletePwd}
                                onChange={(e) => setDeletePwd(e.target.value)}
                                required
                              />
                              <button
                                type="submit"
                                className="profile-account-btn danger"
                                disabled={isSubmittingSec || !deletePwd}
                              >
                                Hapus Akun
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="profile-account-head">
                  <div className="profile-account-head-left">
                    <div className="profile-account-title">
                      <Cloud size={16} />
                      <span>Akun Blexsy (Sinkronisasi Library, Statistik &amp; Perangkat)</span>
                    </div>
                    <div className="profile-account-meta">
                      Masuk atau buat akun lokal di server Blexsy untuk menyinkronkan lagu disukai, album, playlist, statistik global, dan kendali real-time antar perangkat.
                    </div>
                  </div>
                  <div className="profile-auth-tabs" role="tablist" aria-label="Mode autentikasi">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "login"}
                      className={`profile-auth-tab ${authMode === "login" ? "active" : ""}`}
                      onClick={() => {
                        setAuthMode("login");
                        setAuthError(null);
                      }}
                    >
                      Masuk
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authMode === "register"}
                      className={`profile-auth-tab ${authMode === "register" ? "active" : ""}`}
                      onClick={() => {
                        setAuthMode("register");
                        setAuthError(null);
                      }}
                    >
                      Daftar
                    </button>
                  </div>
                </div>

                <form className="profile-auth-form" onSubmit={handleAuthSubmit}>
                  <div className="profile-auth-grid">
                    <label className="profile-auth-field">
                      <span>Username</span>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="contoh: ari_blexsy"
                        autoComplete="username"
                        maxLength={32}
                        required
                      />
                    </label>
                    {authMode === "register" && (
                      <label className="profile-auth-field">
                        <span>Nama Tampilan (opsional)</span>
                        <input
                          type="text"
                          value={registerDisplayName}
                          onChange={(e) => setRegisterDisplayName(e.target.value)}
                          placeholder="contoh: Ari Haryanto"
                          autoComplete="name"
                          maxLength={100}
                        />
                      </label>
                    )}
                    <label className="profile-auth-field">
                      <span>Password (min. 12 karakter)</span>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 12 karakter"
                        autoComplete={authMode === "register" ? "new-password" : "current-password"}
                        maxLength={128}
                        required
                      />
                    </label>
                    <label className="profile-auth-field">
                      <span>Nama Perangkat</span>
                      <input
                        type="text"
                        value={deviceName}
                        onChange={(e) => setDeviceName(e.target.value)}
                        placeholder={defaultDeviceName}
                        maxLength={80}
                        required
                      />
                    </label>
                  </div>

                  {authError && (
                    <div className="profile-auth-error" role="alert">
                      {authError}
                    </div>
                  )}

                  <div className="profile-auth-footer">
                    <button
                      type="submit"
                      className="profile-account-btn primary"
                      disabled={isSubmittingAuth}
                    >
                      {isSubmittingAuth
                        ? "Memproses..."
                        : authMode === "register"
                        ? "Buat Akun & Masuk"
                        : "Masuk ke Akun"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        )}
      </section>

      {isEditing && (
        <div
          className="modal-backdrop"
          onClick={cancelEdit}
          onKeyDown={(e) => {
            if (e.key === "Escape") cancelEdit();
          }}
        >
          <div
            className="fluent-dialog profile-edit-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-edit-dialog-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="profile-edit-dialog-head">
              <h3 id="profile-edit-dialog-title">Edit Profil</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={cancelEdit}
                aria-label="Tutup dialog"
              >
                <X size={16} />
              </button>
            </div>
            <form
              className="profile-edit-dialog-body"
              onSubmit={(e) => {
                e.preventDefault();
                saveEdit();
              }}
            >
              <div className="profile-edit-dialog-avatar-row">
                <img
                  src={avatarUrl}
                  alt={draftName || profileName}
                  className="profile-edit-dialog-avatar"
                />
                {accountSession && (
                  <div className="profile-edit-dialog-avatar-actions">
                    {onUploadProfileAvatar && (
                      <label
                        className="profile-account-btn"
                        title="Unggah foto avatar (PNG/JPEG/WebP maks 2 MiB)"
                      >
                        <Camera size={13} />
                        <span>{isUploadingAvatar ? "Mengunggah..." : "Unggah Foto"}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          style={{ display: "none" }}
                          onChange={handleAvatarFile}
                          disabled={isUploadingAvatar}
                        />
                      </label>
                    )}
                    {accountSession.avatarUrl && onDeleteProfileAvatar && (
                      <button
                        type="button"
                        className="profile-account-btn danger"
                        onClick={() => onDeleteProfileAvatar()}
                        title="Hapus foto kustom"
                      >
                        <Trash2 size={13} />
                        <span>Hapus Foto</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <label className="profile-auth-field">
                <span>Nama Tampilan</span>
                <input
                  type="text"
                  value={draftName}
                  maxLength={100}
                  placeholder="Nama tampilan"
                  aria-label="Nama profil"
                  autoFocus
                  onChange={(e) => setDraftName(e.target.value)}
                />
              </label>

              {accountSession && (
                <label className="profile-auth-field">
                  <span>Seed Avatar DiceBear (opsional)</span>
                  <input
                    type="text"
                    value={draftSeed}
                    maxLength={100}
                    placeholder="Kosongkan untuk mengikuti nama profil"
                    aria-label="Seed avatar"
                    onChange={(e) => setDraftSeed(e.target.value)}
                  />
                </label>
              )}

              {editError && (
                <div className="profile-auth-error" role="alert">
                  {editError}
                </div>
              )}

              <div className="profile-edit-dialog-footer">
                <button
                  type="button"
                  className="profile-account-btn"
                  onClick={cancelEdit}
                >
                  Batal
                </button>
                <button type="submit" className="profile-account-btn primary">
                  Simpan Profil
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
