import { X } from "lucide-react";
import type { DesktopSettings } from "@/types";

interface SettingsDialogProps {
  settings: DesktopSettings;
  discordStatus: string;
  dataDirPath: string;
  onClose: () => void;
  onSettingsChange: (settings: DesktopSettings) => void;
  onNormalization: (enabled: boolean) => void;
  onClearCache: () => void;
}

export function SettingsDialog({
  settings, discordStatus, dataDirPath, onClose, onSettingsChange,
  onNormalization, onClearCache,
}: SettingsDialogProps) {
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
        </div>
      </div>
    </div>
  );
}
