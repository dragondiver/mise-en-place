"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};
const getSupportedSnapshot = () => typeof navigator !== "undefined" && "wakeLock" in navigator;
const getSupportedServerSnapshot = () => false;

type WakeLockSentinel = {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (event: "release", listener: () => void) => void;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> };
};

// useWakeLock — keep the screen on while `enabled` is true.
// Re-acquires the lock automatically when the tab becomes visible again
// (browsers drop the lock on tab hide).
export function useWakeLock(enabled: boolean) {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const supported = useSyncExternalStore(noopSubscribe, getSupportedSnapshot, getSupportedServerSnapshot);

  const acquire = useCallback(async () => {
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock || sentinelRef.current) return;
    try {
      const sentinel = await nav.wakeLock.request("screen");
      sentinelRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (sentinelRef.current === sentinel) sentinelRef.current = null;
      });
    } catch {
      // user denied / battery low / not in foreground — silently ignore
    }
  }, []);

  const release = useCallback(async () => {
    const sentinel = sentinelRef.current;
    sentinelRef.current = null;
    if (sentinel && !sentinel.released) {
      try { await sentinel.release(); } catch { /* noop */ }
    }
  }, []);

  useEffect(() => {
    if (!supported) return;
    if (enabled) {
      acquire();
      const onVisible = () => {
        if (document.visibilityState === "visible" && enabled) acquire();
      };
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        document.removeEventListener("visibilitychange", onVisible);
        release();
      };
    }
    release();
  }, [enabled, supported, acquire, release]);

  return { supported };
}
