"use client";

export const LOADER_MEDIA_CLASS =
  "pointer-events-none relative h-28 w-28 select-none object-contain sm:h-32 sm:w-32";

export const LOADER_OVERLAY_CLASS =
  "pointer-events-none fixed inset-x-0 top-14 bottom-16 md:top-16 md:bottom-0 flex select-none items-center justify-center";

export function LoadingScreen() {
  return (
    <div
      role="status"
      aria-label="Loading"
      data-hub-loader=""
      className={`${LOADER_OVERLAY_CLASS} z-20 bg-transparent`}
    >
      <img
        src="/loading-loop-v3.webp"
        alt=""
        draggable={false}
        className={LOADER_MEDIA_CLASS}
      />
    </div>
  );
}
