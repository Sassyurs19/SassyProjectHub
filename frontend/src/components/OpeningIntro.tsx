"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LOADER_MEDIA_CLASS, LOADER_OVERLAY_CLASS } from "./LoadingScreen";

const INTRO_SESSION_KEY = "hub_opening_intro_seen";
const INTRO_DURATION_MS = 2150;
const INTRO_FADE_MS = 420;

export function OpeningIntro() {
  const [phase, setPhase] = useState<"hidden" | "playing" | "fading">("hidden");
  const finishedRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    try {
      sessionStorage.setItem(INTRO_SESSION_KEY, "1");
    } catch {
      // ignore storage errors
    }
    // Reveal the app shell in sync with the intro fade-out over the live background.
    delete document.documentElement.dataset.introPlaying;
    setPhase("fading");
    hideTimerRef.current = window.setTimeout(() => setPhase("hidden"), INTRO_FADE_MS);
  }, []);

  const startFinishTimer = useCallback(() => {
    if (finishedRef.current || timerRef.current !== null) return;
    timerRef.current = window.setTimeout(finish, INTRO_DURATION_MS);
  }, [finish]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (sessionStorage.getItem(INTRO_SESSION_KEY) === "1") {
        delete document.documentElement.dataset.introPlaying;
        return;
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        sessionStorage.setItem(INTRO_SESSION_KEY, "1");
        delete document.documentElement.dataset.introPlaying;
        return;
      }
    } catch {
      delete document.documentElement.dataset.introPlaying;
      return;
    }

    document.documentElement.dataset.introPlaying = "true";
    setPhase("playing");
    const fallback = window.setTimeout(finish, 3400);
    return () => {
      window.clearTimeout(fallback);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      delete document.documentElement.dataset.introPlaying;
    };
  }, [finish]);

  useEffect(() => {
    if (phase !== "playing" || !imgRef.current) return;
    if (imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      startFinishTimer();
    }
  }, [phase, startFinishTimer]);

  if (phase === "hidden") return null;

  return (
    <div
      aria-hidden="true"
      className={`${LOADER_OVERLAY_CLASS} z-[100] bg-transparent transition-opacity duration-[420ms] ${
        phase === "fading" ? "opacity-0" : "opacity-100"
      }`}
    >
      <img
        ref={imgRef}
        src="/opening-intro-v3.webp"
        alt=""
        draggable={false}
        onLoad={startFinishTimer}
        onError={finish}
        className={`${LOADER_MEDIA_CLASS} animate-hub-loader-in`}
      />
    </div>
  );
}
