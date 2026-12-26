"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const INTRO_SESSION_KEY = "hub_opening_intro_seen";

export function OpeningIntro() {
  const [phase, setPhase] = useState<"hidden" | "playing" | "fading">("hidden");
  const finishedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    try {
      sessionStorage.setItem(INTRO_SESSION_KEY, "1");
    } catch {
      // ignore storage errors
    }
    setPhase("fading");
    window.setTimeout(() => setPhase("hidden"), 320);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      if (sessionStorage.getItem(INTRO_SESSION_KEY) === "1") return;
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        sessionStorage.setItem(INTRO_SESSION_KEY, "1");
        return;
      }
    } catch {
      return;
    }

    setPhase("playing");
    const fallback = window.setTimeout(finish, 2600);
    return () => window.clearTimeout(fallback);
  }, [finish]);

  useEffect(() => {
    if (phase !== "playing" || !videoRef.current) return;
    const vid = videoRef.current;
    vid.muted = true;
    vid.volume = 0;
    const p = vid.play();
    if (p && typeof p.catch === "function") {
      p.catch(finish);
    }
  }, [phase, finish]);

  if (phase === "hidden") return null;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-[100] flex select-none items-center justify-center bg-black transition-opacity duration-300 ${
        phase === "fading" ? "opacity-0" : "opacity-100"
      }`}
    >
      <video
        ref={videoRef}
        src="/opening-intro.mp4"
        autoPlay
        muted
        playsInline
        preload="auto"
        controls={false}
        disablePictureInPicture
        onEnded={finish}
        onError={finish}
        className="pointer-events-none h-44 w-44 select-none object-contain mix-blend-screen sm:h-52 sm:w-52"
      />
    </div>
  );
}
