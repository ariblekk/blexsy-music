import React from "react";
import {
  Laptop,
  MonitorSpeaker,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Smartphone,
} from "lucide-react";
import { formatRelativeUnixTime } from "@/lib/account-sync";
import type {
  AccountDevice,
  AccountPlayerSnapshot,
  AccountSessionView,
} from "@/types";

interface DeviceConnectPopoverProps {
  anchor: "top" | "bottom";
  session: AccountSessionView | null;
  devices: AccountDevice[];
  player: AccountPlayerSnapshot | null;
  isLocallyPlaying: boolean;
  onRefresh: () => void;
  onTransfer: (deviceId: string) => void;
  onResumeHere: () => void;
  onSendCommand: (commandType: string, value?: unknown) => void;
  onOpenAccount: () => void;
  onClose: () => void;
}

function isMobileDeviceName(name: string): boolean {
  return /android|phone|pixel|samsung|galaxy|xiaomi|redmi|poco|oppo|vivo|realme|iphone|ipad|mobile|oneplus|huawei|motorola|nothing/i.test(
    name
  );
}

export const DeviceConnectPopover: React.FC<DeviceConnectPopoverProps> = ({
  anchor,
  session,
  devices,
  player,
  isLocallyPlaying,
  onRefresh,
  onTransfer,
  onResumeHere,
  onSendCommand,
  onOpenAccount,
  onClose,
}) => {
  const activeDeviceId = player?.deviceId || (isLocallyPlaying ? session?.deviceId : null);
  const activeDevice = devices.find((d) => d.id === activeDeviceId) || null;
  const isOtherDeviceActive = Boolean(
    session && player?.state && player.deviceId && player.deviceId !== session.deviceId
  );
  const currentDeviceName = activeDevice
    ? activeDevice.id === session?.deviceId
      ? `${activeDevice.name} (Perangkat ini)`
      : activeDevice.name
    : session
    ? `${session.deviceName} (Perangkat ini)`
    : "Perangkat ini";

  const otherDevices = session
    ? devices.filter((d) => d.id !== activeDeviceId)
    : [];

  return (
    <div
      className={`device-connect-popover anchor-${anchor}`}
      role="dialog"
      aria-label="Hubungkan ke perangkat"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="device-connect-header">
        <span>Hubungkan ke perangkat</span>
        {session && (
          <button
            className="icon-btn device-connect-refresh-btn"
            onClick={onRefresh}
            title="Segarkan daftar perangkat"
            aria-label="Segarkan daftar perangkat"
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>

      {!session ? (
        <div className="device-connect-empty">
          <MonitorSpeaker size={26} color="var(--primary)" />
          <p>
            Masuk ke Akun Blexsy untuk pindah pemutaran antar Desktop &amp; Android secara real-time.
          </p>
          <button
            className="btn-primary device-connect-login-btn"
            onClick={() => {
              onOpenAccount();
              onClose();
            }}
          >
            Masuk ke Akun Blexsy
          </button>
        </div>
      ) : (
        <>
          <div className="device-connect-current">
            <div className="device-connect-current-top">
              <div className="device-connect-active-icon">
                <MonitorSpeaker size={18} />
              </div>
              <div className="device-connect-current-meta">
                <div className="device-connect-current-label">Perangkat saat ini</div>
                <div className="device-connect-current-name">{currentDeviceName}</div>
              </div>
            </div>

            {isOtherDeviceActive && player?.state && (
              <div className="device-connect-remote">
                <div className="device-connect-remote-track">
                  {player.state.track.title} — {player.state.track.artist}
                </div>
                <div className="device-connect-remote-actions">
                  <button
                    className="icon-btn device-connect-ctrl-btn"
                    onClick={() => onSendCommand("previous")}
                    title="Sebelumnya"
                    aria-label="Sebelumnya di perangkat aktif"
                  >
                    <SkipBack size={14} />
                  </button>
                  <button
                    className="icon-btn device-connect-ctrl-btn is-primary"
                    onClick={() => onSendCommand(player.state?.playing ? "pause" : "play")}
                    title={player.state.playing ? "Jeda" : "Putar"}
                    aria-label={player.state.playing ? "Jeda perangkat aktif" : "Putar di perangkat aktif"}
                  >
                    {player.state.playing ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                  <button
                    className="icon-btn device-connect-ctrl-btn"
                    onClick={() => onSendCommand("next")}
                    title="Berikutnya"
                    aria-label="Berikutnya di perangkat aktif"
                  >
                    <SkipForward size={14} />
                  </button>
                  <button
                    className="btn-primary device-connect-resume-btn"
                    onClick={() => {
                      onResumeHere();
                      onClose();
                    }}
                  >
                    Putar di sini
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="device-connect-section-title">Pilih perangkat lain</div>
          {otherDevices.length === 0 ? (
            <div className="device-connect-hint">
              Buka Blexsy di perangkat lain dengan akun yang sama untuk memindahkan pemutaran.
            </div>
          ) : (
            <div className="device-connect-list">
              {otherDevices.map((dev) => {
                const isSelf = dev.id === session.deviceId;
                const IconComp = isMobileDeviceName(dev.name) ? Smartphone : Laptop;
                return (
                  <button
                    key={dev.id}
                    className="device-connect-item"
                    onClick={() => {
                      if (isSelf && isOtherDeviceActive) {
                        onResumeHere();
                      } else {
                        onTransfer(dev.id);
                      }
                      onClose();
                    }}
                  >
                    <IconComp size={18} className="device-connect-item-icon" />
                    <div className="device-connect-item-meta">
                      <div className="device-connect-item-name">
                        {isSelf ? `${dev.name} (Perangkat ini)` : dev.name}
                      </div>
                      <div className={`device-connect-item-status ${dev.online ? "is-online" : ""}`}>
                        <span className={`device-connect-dot ${dev.online ? "is-online" : ""}`} />
                        {dev.online ? "Online" : formatRelativeUnixTime(dev.lastSeen)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
