import { useEffect, useState } from "react";

export function useScreenWakeLock(active: boolean, onError: (message: string) => void) {
  const [requested, setRequested] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const supported = "wakeLock" in navigator;

  useEffect(() => {
    if (!active || !requested || !supported) return;
    let disposed = false;
    let pending = false;
    let lock: WakeLockSentinel | null = null;

    const acquire = async () => {
      if (disposed || pending || lock || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (disposed) {
          await next.release();
          return;
        }
        lock = next;
        setEnabled(true);
        next.addEventListener("release", () => {
          if (disposed || lock !== next) return;
          lock = null;
          setEnabled(false);
        });
      } catch {
        if (!disposed) {
          setRequested(false);
          onError("Keep awake tidak tersedia atau ditolak sistem.");
        }
      } finally {
        pending = false;
      }
    };

    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", acquire);
      setEnabled(false);
      void lock?.release().catch(() => {});
    };
  }, [active, requested, supported, onError]);

  return { enabled, supported, toggle: () => setRequested((value) => !value) };
}
