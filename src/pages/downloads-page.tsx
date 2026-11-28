import { AlertCircle, Download, FolderOpen, Loader2, Play, RotateCw, Trash2, X } from "lucide-react";
import { formatTime } from "@/lib/format-time";
import type { DownloadedTrack, DownloadJob, Track, TrackContextMenu } from "@/types";

interface DownloadsPageProps {
  downloads: DownloadedTrack[];
  activeDownloads?: DownloadJob[];
  currentTrack: Track | null;
  playTrack: (track: Track, contextList?: Track[], title?: string | null) => void;
  setContextMenu: (menu: TrackContextMenu) => void;
  onOpenFolder: (filePath?: string) => void;
  onDeleteDownload: (trackId: string) => void;
  onRetryDownload?: (track: Track) => void;
  onDismissDownloadJob?: (trackId: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function describeJob(job: DownloadJob): string {
  if (job.status === "error") return job.error || "Gagal mengunduh lagu.";
  if (job.status === "resolving") return "Menyiapkan stream audio...";
  if (job.status === "saving") return "Menyimpan file ke Music/Blexsy...";
  if (job.totalBytes && job.totalBytes > 0) {
    return `${formatBytes(job.downloadedBytes)} / ${formatBytes(job.totalBytes)} • ${job.percent}%`;
  }
  return job.downloadedBytes > 0 ? `${formatBytes(job.downloadedBytes)} diunduh...` : "Mengunduh...";
}

export function DownloadsPage({
  downloads,
  activeDownloads = [],
  currentTrack,
  playTrack,
  setContextMenu,
  onOpenFolder,
  onDeleteDownload,
  onRetryDownload,
  onDismissDownloadJob,
}: DownloadsPageProps) {
  const tracks = downloads.map((item) => item.track);
  const totalBytes = downloads.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);

  return (
    <div>
      <div className="downloads-header">
        <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
          {downloads.length} lagu tersimpan • {formatBytes(totalBytes)}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {tracks.length > 0 && (
            <button
              className="play-circle-btn"
              style={{ width: "auto", height: 36, borderRadius: 999, padding: "0 16px", gap: 6, fontWeight: 700, fontSize: 13 }}
              onClick={() => playTrack(tracks[0], tracks, "Unduhan")}
            >
              <Play size={14} />
              <span>Putar Semua</span>
            </button>
          )}
          <button
            className="section-action"
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            onClick={() => onOpenFolder()}
          >
            <FolderOpen size={14} />
            <span>Buka Folder</span>
          </button>
        </div>
      </div>

      {/* Live Download Progress & Failed Jobs */}
      {activeDownloads.length > 0 && (
        <div className="download-jobs-list">
          {activeDownloads.map((job) => {
            const isError = job.status === "error";
            const indeterminate = !isError && (!job.totalBytes || job.status === "resolving");
            return (
              <div key={job.track.id} className={`download-job-card ${isError ? "is-error" : ""}`}>
                <div className="track-tile-cover" style={{ width: 44, height: 44, minWidth: 44 }}>
                  {job.track.image && <img src={job.track.image} alt="" />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {job.track.title}
                    </div>
                    <span className="mono" style={{ fontSize: 11.5, color: isError ? "var(--danger)" : "var(--primary)", flexShrink: 0 }}>
                      {isError ? "Gagal" : `${job.percent}%`}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: isError ? "#f87171" : "var(--text-secondary)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {describeJob(job)}
                  </div>
                  <div className="download-progress-track" role="progressbar" aria-valuenow={job.percent} aria-valuemin={0} aria-valuemax={100}>
                    <div
                      className={`download-progress-fill ${isError ? "is-error" : ""} ${indeterminate ? "is-indeterminate" : ""}`}
                      style={{ width: indeterminate ? "35%" : `${Math.max(4, Math.min(100, job.percent))}%` }}
                    />
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  {isError ? (
                    <>
                      {onRetryDownload && (
                        <button
                          className="icon-btn"
                          style={{ width: 30, height: 30 }}
                          title="Coba unduh lagi"
                          aria-label={`Coba unduh lagi ${job.track.title}`}
                          onClick={() => onRetryDownload(job.track)}
                        >
                          <RotateCw size={15} />
                        </button>
                      )}
                      {onDismissDownloadJob && (
                        <button
                          className="icon-btn"
                          style={{ width: 30, height: 30 }}
                          title="Tutup"
                          aria-label={`Tutup status ${job.track.title}`}
                          onClick={() => onDismissDownloadJob(job.track.id)}
                        >
                          <X size={15} />
                        </button>
                      )}
                    </>
                  ) : (
                    <span style={{ display: "inline-flex", alignItems: "center", padding: "0 6px", color: "var(--primary)" }}>
                      <Loader2 size={16} className="spin-icon" />
                    </span>
                  )}
                  {isError && !onRetryDownload && <AlertCircle size={16} color="var(--danger)" />}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {downloads.length === 0 && activeDownloads.length === 0 ? (
        <div className="downloads-empty">
          <Download size={28} color="var(--text-tertiary)" />
          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 10 }}>Belum ada lagu yang diunduh</div>
          <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>
            Klik kanan lagu atau tekan tombol Unduh di player untuk menyimpan audio ke folder Music/Blexsy.
          </div>
        </div>
      ) : downloads.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {downloads.map((item) => {
            const isPlayingThis = currentTrack?.id === item.track.id;
            return (
              <div
                key={item.track.id}
                className={`track-tile ${isPlayingThis ? "active" : ""}`}
                onClick={() => playTrack(item.track, tracks, "Unduhan")}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ x: e.clientX, y: e.clientY, track: item.track, queueContext: tracks });
                }}
              >
                <div className="track-tile-cover">
                  {item.track.image && <img src={item.track.image} alt="" />}
                  <div className="track-tile-play-overlay">
                    <Play size={16} color="#fff" fill="#fff" />
                  </div>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 600,
                      color: isPlayingThis ? "var(--primary)" : "#fff",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item.track.title}
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: "var(--text-secondary)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item.track.artist} • {item.fileName}
                  </div>
                </div>
                <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)", marginRight: 8 }}>
                  {formatBytes(item.sizeBytes)}
                </span>
                <span className="mono" style={{ fontSize: 12, color: "var(--text-tertiary)", minWidth: 40, textAlign: "right" }}>
                  {item.track.durationMs ? formatTime(item.track.durationMs) : ""}
                </span>
                <button
                  className="icon-btn"
                  style={{ width: 30, height: 30 }}
                  title="Tampilkan di Explorer"
                  aria-label={`Buka lokasi ${item.track.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenFolder(item.filePath);
                  }}
                >
                  <FolderOpen size={15} />
                </button>
                <button
                  className="icon-btn"
                  style={{ width: 30, height: 30 }}
                  title="Hapus file unduhan"
                  aria-label={`Hapus unduhan ${item.track.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteDownload(item.track.id);
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
