import { useState } from "react";
import { X } from "lucide-react";
import { ChangelogDialog } from "@/components/changelog-dialog";
import { EQ_BANDS, EQ_MAX_DB, EQ_MIN_DB, EQ_PRESETS, normalizeEqBands } from "@/lib/audio-eq";
import type { AppUpdateInfo, DesktopSettings } from "@/types";

interface SettingsDialogProps {
  settings: DesktopSettings;
  discordStatus: string;
  dataDirPath: string;
  updateInfo?: AppUpdateInfo | null;
  isCheckingUpdate?: boolean;
  updateError?: string | null;
  onClose: () => void;
  onSettingsChange: (settings: DesktopSettings) => void;
  onNormalization: (enabled: boolean) => void;
  onClearCache: () => void;
  onCheckUpdate?: () => void;
  onOpenExternalUrl?: (url: string) => void;
}

export function SettingsDialog({
  settings, discordStatus, dataDirPath, updateInfo, isCheckingUpdate, updateError,
  onClose, onSettingsChange, onNormalization, onClearCache, onCheckUpdate, onOpenExternalUrl,
}: SettingsDialogProps) {
  const [showChangelog, setShowChangelog] = useState(false);

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
    >
      <div className="fluent-dialog" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 20px",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <span style={{ fontWeight: 700, fontSize: 15 }}>
            Pengaturan Desktop (Tauri Rust)
          </span>
          <button
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div
          style={{
            padding: "16px 20px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          {/* Audio Normalization */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                Normalisasi Audio (Loudness Stabilization)
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                Stabilkan kekerasan suara otomatis di semua lagu
              </div>
            </div>
            <div
              className={`fluent-switch ${settings.audioNormalization ? "on" : ""}`}
              onClick={() => {
                const next = !settings.audioNormalization;
                onNormalization(next);
              }}
            >
              <div className="fluent-switch-thumb" />
            </div>
          </div>

          {/* 10-Band Equalizer */}
          <div className="eq-settings-block">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>Equalizer 10-Band</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  Atur profil suara secara real-time dengan preset atau manual
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-label="Equalizer 10-Band"
                aria-checked={Boolean(settings.eqEnabled)}
                className={`fluent-switch ${settings.eqEnabled ? "on" : ""}`}
                onClick={() =>
                  onSettingsChange({
                    ...settings,
                    eqEnabled: !settings.eqEnabled,
                    eqBands: normalizeEqBands(settings.eqBands),
                    eqPreset: settings.eqPreset || "Flat",
                  })
                }
              >
                <div className="fluent-switch-thumb" />
              </button>
            </div>
            {settings.eqEnabled && (() => {
              const bands = normalizeEqBands(settings.eqBands);
              const activePreset = settings.eqPreset || "Custom";
              return (
                <div className="eq-panel">
                  <div className="eq-presets">
                    {Object.entries(EQ_PRESETS).map(([name, presetBands]) => (
                      <button
                        key={name}
                        type="button"
                        className={`eq-preset-pill ${activePreset === name ? "active" : ""}`}
                        onClick={() =>
                          onSettingsChange({
                            ...settings,
                            eqEnabled: true,
                            eqPreset: name,
                            eqBands: [...presetBands],
                          })
                        }
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <div className="eq-bands-grid" aria-label="Slider frekuensi equalizer">
                    {EQ_BANDS.map((band, idx) => {
                      const db = bands[idx] ?? 0;
                      return (
                        <div key={band.freq} className="eq-band-col">
                          <span className="mono eq-band-db">
                            {db > 0 ? `+${db}` : db}
                          </span>
                          <input
                            type="range"
                            className="eq-band-range"
                            aria-label={`Equalizer ${band.label} Hz`}
                            min={EQ_MIN_DB}
                            max={EQ_MAX_DB}
                            step={0.5}
                            value={db}
                            onChange={(e) => {
                              const next = [...bands];
                              next[idx] = Number(e.target.value);
                              onSettingsChange({
                                ...settings,
                                eqEnabled: true,
                                eqPreset: "Custom",
                                eqBands: next,
                              });
                            }}
                          />
                          <span className="mono eq-band-freq">{band.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Autoplay Radio</div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                Lanjutkan dengan lagu serupa saat antrean habis dan repeat mati
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Autoplay Radio"
              aria-checked={settings.autoplayEnabled}
              className={`fluent-switch ${settings.autoplayEnabled ? "on" : ""}`}
              onClick={() => onSettingsChange({ ...settings, autoplayEnabled: !settings.autoplayEnabled })}
            >
              <div className="fluent-switch-thumb" />
            </button>
          </div>

          {/* Close to Tray */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                Tutup ke System Tray
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                Musik tetap berjalan di latar belakang saat tombol X ditekan
              </div>
            </div>
            <div
              className={`fluent-switch ${settings.closeToTray ? "on" : ""}`}
              onClick={() =>
                onSettingsChange({ ...settings, closeToTray: !settings.closeToTray })
              }
            >
              <div className="fluent-switch-thumb" />
            </div>
          </div>

          {/* Discord Rich Presence */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                  Discord Rich Presence
                </div>
                <div style={{ fontSize: 11.5, color: "var(--primary)" }}>
                  Status: {discordStatus}
                </div>
              </div>
              <div
                className={`fluent-switch ${settings.discordRpcEnabled ? "on" : ""}`}
                onClick={() =>
                  onSettingsChange({
                    ...settings,
                    discordRpcEnabled: !settings.discordRpcEnabled,
                  })
                }
              >
                <div className="fluent-switch-thumb" />
              </div>
            </div>
            {settings.discordRpcEnabled && (
              <input
                type="text"
                className="profile-card-name-input"
                style={{ height: 32, fontSize: 12.5, fontWeight: 500 }}
                value={settings.discordClientId}
                placeholder="Discord Application ID (opsional)"
                aria-label="Discord Application ID"
                onChange={(e) =>
                  onSettingsChange({
                    ...settings,
                    discordClientId: e.target.value.replace(/\D/g, ""),
                  })
                }
              />
            )}
          </div>

          {/* Storage & Cache */}
          <div
            style={{
              borderTop: "1px solid rgba(255,255,255,0.08)",
              paddingTop: 12,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>Folder Data</div>
              <div style={{ fontSize: 11, color: "var(--text-tertiary)" }}>
                {dataDirPath}
              </div>
            </div>
            <button
              className="section-action"
              onClick={onClearCache}
            >
              Bersihkan Cache
            </button>
          </div>

          {/* App Updates */}
          <div
            style={{
              borderTop: "1px solid rgba(255,255,255,0.08)",
              paddingTop: 12,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  Pembaruan Aplikasi
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: updateError
                      ? "#f87171"
                      : updateInfo?.hasUpdate
                      ? "var(--primary)"
                      : "var(--text-tertiary)",
                  }}
                >
                  {updateError
                    ? updateError
                    : updateInfo?.hasUpdate
                    ? `Versi baru v${updateInfo.latestVersion} tersedia (saat ini v${updateInfo.currentVersion})`
                    : updateInfo
                    ? `Sudah versi terbaru (v${updateInfo.currentVersion})`
                    : "Cek rilis terbaru dari GitHub Releases"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
                <button
                  className="section-action"
                  onClick={() => setShowChangelog(true)}
                >
                  Changelog
                </button>
                {onCheckUpdate && (
                  <button
                    className="section-action"
                    onClick={onCheckUpdate}
                    disabled={!!isCheckingUpdate}
                  >
                    {isCheckingUpdate ? "Mengecek..." : "Cek Update"}
                  </button>
                )}
              </div>
            </div>
            {updateInfo?.hasUpdate && (
              <div
                style={{
                  background: "rgba(139, 195, 74, 0.1)",
                  border: "1px solid rgba(139, 195, 74, 0.28)",
                  borderRadius: 8,
                  padding: "10px 12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                {updateInfo.notes && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: "var(--text-secondary)",
                      whiteSpace: "pre-line",
                      maxHeight: 96,
                      overflowY: "auto",
                    }}
                  >
                    {updateInfo.notes}
                  </div>
                )}
                {onOpenExternalUrl && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      className="section-action"
                      style={{
                        background: "var(--primary)",
                        color: "#090c06",
                        fontWeight: 700,
                      }}
                      onClick={() => onOpenExternalUrl(updateInfo.downloadUrl)}
                    >
                      Unduh v{updateInfo.latestVersion}
                    </button>
                    {updateInfo.releaseUrl !== updateInfo.downloadUrl && (
                      <button
                        className="section-action"
                        onClick={() => onOpenExternalUrl(updateInfo.releaseUrl)}
                      >
                        Catatan Rilis
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {showChangelog && (
        <ChangelogDialog onClose={() => setShowChangelog(false)} />
      )}
    </div>
  );
}
