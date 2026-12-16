import { useState, type ChangeEvent, type FormEvent } from "react";
import {
  Camera,
  Check,
  Cloud,
  Heart,
  KeyRound,
  Library,
  ListMusic,
  LogOut,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  resolveAccountAvatarUrl,
} from "@/lib/account-sync";
import type {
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
  onAccountLogin?: (username: string, password: string, deviceName: string) => Promise<void>;
  onAccountRegister?: (
    username: string,
    password: string,
    deviceName: string,
    displayName?: string
  ) => Promise<void>;
  onAccountLogout?: () => Promise<void>;
  onAccountChangePassword?: (
    currentPassword: string,
    newPassword: string,
    revokeOtherSessions: boolean
  ) => Promise<void>;
  onAccountDeleteAccount?: (password: string) => Promise<void>;
  customAvatarUrl?: string | null;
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
  onAccountLogin,
  onAccountRegister,
  onAccountLogout,
  onAccountChangePassword,
  onAccountDeleteAccount,
  customAvatarUrl = null,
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
  const deviceName = defaultDeviceName;
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  // Account security section state
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deletePwd, setDeletePwd] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [securityMsg, setSecurityMsg] = useState<string | null>(null);
  const [isSubmittingSec, setIsSubmittingSec] = useState(false);

  const activeName = isEditing ? draftName : profileName;
  const previewSession: AccountSessionView | null = accountSession
    ? {
        ...accountSession,
        avatarSeed: isEditing ? draftSeed.trim() || null : accountSession.avatarSeed,
      }
    : null;
  const avatarUrl =
    customAvatarUrl ??
    (previewSession
      ? resolveAccountAvatarUrl(previewSession, activeName)
      : buildNotionistsAvatarUrl(activeName));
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
    if (!accountSession || !onAccountDeleteAccount || !deletePwd || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onAccountDeleteAccount(deletePwd);
      setDeletePwd("");
      setShowDeleteDialog(false);
    } catch (err) {
      setDeleteError(String(err));
    } finally {
      setIsDeleting(false);
    }
  };

  const stats = [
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

        {/* Overlapping avatar and edit action */}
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
            <button
              type="button"
              className="profile-card-edit-icon-btn"
              onClick={openEdit}
              title="Edit Profil"
              aria-label="Edit Profil"
            >
              <Pencil size={15} />
            </button>
            {accountSession && onAccountLogout && (
              <button
                type="button"
                className="profile-account-btn danger"
                onClick={() => onAccountLogout()}
                aria-label="Keluar Akun"
              >
                <LogOut size={15} />
                <span>Keluar</span>
              </button>
            )}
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

        {/* Collection counts */}
        <div className="profile-card-stats" aria-label="Statistik mendengarkan">
          {stats.map(({ label, val, icon: Icon, tone }) => (
            <div key={label} className="profile-card-stat">
              <div className="profile-card-stat-top">
                <Icon size={15} className={`profile-card-stat-icon ${tone}`} />
                <span className="profile-card-stat-val">{val}</span>
              </div>
              <span className="profile-card-stat-label">{label}</span>
            </div>
          ))}
        </div>

        <div className="profile-listening-cards" aria-label="Ringkasan mendengarkan">
          <section className="profile-listening-card" aria-label="Total putaran">
            <span className="profile-listening-period">Sepanjang waktu</span>
            <span className="profile-card-stat-label">Total putaran</span>
            <strong className="profile-listening-value">{totalPlays.toLocaleString("id-ID")}</strong>
          </section>
          <section className="profile-listening-card" aria-label="Artis teratas">
            <span className="profile-card-stat-label">Artis teratas</span>
            <strong className="profile-listening-artist">{accountStats?.topArtists[0]?.name || "Belum ada artis"}</strong>
            {accountStats?.topArtists[0] && (
              <span className="profile-card-stat-label">{accountStats.topArtists[0].playCount.toLocaleString("id-ID")} putaran</span>
            )}
          </section>
        </div>

        {accountSession ? (
          <div className="profile-security-block">
            {onAccountChangePassword && (
              <details className="profile-security-collapse">
                <summary className="profile-security-toggle">
                  <KeyRound size={14} />
                  <span>Keamanan Akun</span>
                </summary>
                <div className="profile-security-body">
                  {securityMsg && <div className="profile-auth-error" role="status">{securityMsg}</div>}
                  <form className="profile-security-form" onSubmit={handleChangePwdSubmit}>
                    <div className="profile-stats-col-title">Ganti Password</div>
                    <div className="profile-auth-grid">
                      <label className="profile-auth-field">
                        <span>Password Saat Ini</span>
                        <input
                          type="password"
                          value={curPwd}
                          autoComplete="current-password"
                          maxLength={128}
                          onChange={(e) => setCurPwd(e.target.value)}
                          required
                        />
                      </label>
                      <label className="profile-auth-field">
                        <span>Password Baru (min. 12 karakter)</span>
                        <input
                          type="password"
                          value={newPwd}
                          autoComplete="new-password"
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
                </div>
              </details>
            )}
            {onAccountDeleteAccount && (
              <button
                type="button"
                className="profile-account-btn danger"
                onClick={() => {
                  setDeletePwd("");
                  setDeleteError(null);
                  setShowDeleteDialog(true);
                }}
              >
                <Trash2 size={14} />
                <span>Hapus Akun</span>
              </button>
            )}
          </div>
        ) : showAccountSection && (
          <section className="profile-account-panel" aria-label="Akun Cloud Blexsy">
              <>
                <div className="profile-account-head">
                  <div className="profile-account-head-left">
                    <div className="profile-account-title">
                      <Cloud size={16} />
                      <span>Akun Blexsy (Sinkronisasi Library, Statistik &amp; Perangkat)</span>
                    </div>
                    <div className="profile-account-meta">
                      Masuk atau buat akun lokal di server Blexsy untuk menyinkronkan lagu disukai, album, playlist, dan riwayat.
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
          </section>
        )}
      </section>

      {accountSession && onAccountDeleteAccount && (
        <Dialog open={showDeleteDialog} onOpenChange={(open) => {
          if (isDeleting) return;
          setShowDeleteDialog(open);
          if (!open) {
            setDeletePwd("");
            setDeleteError(null);
          }
        }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Hapus Akun Permanen</DialogTitle>
            </DialogHeader>
            <form className="profile-edit-dialog-body" onSubmit={handleDeleteAccountSubmit}>
              <DialogDescription>
                Semua playlist, lagu disukai, riwayat, avatar, dan sesi perangkat akan dihapus permanen. Tindakan ini tidak dapat dibatalkan. Masukkan password saat ini untuk melanjutkan.
              </DialogDescription>
              <label className="profile-auth-field">
                <span>Password Saat Ini</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={deletePwd}
                  onChange={(e) => setDeletePwd(e.target.value)}
                  maxLength={128}
                  disabled={isDeleting}
                  required
                />
              </label>
              {deleteError && <div className="profile-auth-error" role="alert">{deleteError}</div>}
              <div className="profile-edit-dialog-footer">
                <button type="button" className="profile-account-btn" disabled={isDeleting} onClick={() => {
                  setShowDeleteDialog(false);
                  setDeletePwd("");
                  setDeleteError(null);
                }}>Batal</button>
                <button type="submit" className="profile-account-btn danger" disabled={isDeleting || !deletePwd}>
                  {isDeleting ? "Menghapus..." : "Hapus Akun Permanen"}
                </button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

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
