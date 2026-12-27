"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

import { clearApiCache } from "@/lib/api";
import { CLIENT_BUILD_ID } from "@/lib/buildVersion";

const RELOAD_GUARD_KEY = "hub_reloaded_for_build";
const CHECK_INTERVAL_MS = 30_000;

async function clearBrowserCaches() {
  clearApiCache();
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // ignore SW errors
  }
  try {
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // ignore Cache API errors
  }
}

function forceFreshReload(tag: string) {
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === tag) return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, tag);
  } catch {
    // proceed anyway if storage blocked
  }
  clearBrowserCaches().finally(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("_fresh", tag);
    window.location.replace(url.toString());
  });
}

export function FreshnessGuard() {
  const pathname = usePathname();
  const checkingRef = useRef(false);

  // Strip temporary ?_fresh=... query param so URLs stay clean.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("_fresh")) {
      url.searchParams.delete("_fresh");
      const clean = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, "", clean || "/");
    }
  }, [pathname]);

  // Clear stale service workers / Cache Storage on initial boot.
  useEffect(() => {
    if (typeof window === "undefined") return;
    clearBrowserCaches().catch(() => {});
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const checkVersion = async () => {
      if (checkingRef.current || document.visibilityState === "hidden") return;
      checkingRef.current = true;
      try {
        const res = await fetch(`/build-version.json?t=${Date.now()}`, {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        if (data?.buildId && data.buildId !== CLIENT_BUILD_ID) {
          forceFreshReload(data.buildId);
        } else {
          try {
            sessionStorage.removeItem(RELOAD_GUARD_KEY);
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore transient network errors
      } finally {
        checkingRef.current = false;
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") checkVersion();
    };
    const onPageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted) checkVersion();
    };
    const isChunkError = (msg: string) =>
      /ChunkLoadError|Loading chunk \d+ failed|Failed to fetch dynamically imported module/i.test(
        msg
      );
    const onError = (ev: ErrorEvent) => {
      if (isChunkError(ev.message || "")) forceFreshReload(`chunk-${Date.now()}`);
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason instanceof Error ? ev.reason.message : String(ev.reason || "");
      if (isChunkError(reason)) forceFreshReload(`chunk-${Date.now()}`);
    };

    checkVersion();
    const timer = window.setInterval(checkVersion, CHECK_INTERVAL_MS);
    window.addEventListener("focus", checkVersion);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkVersion);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, [pathname]);

  return null;
}
