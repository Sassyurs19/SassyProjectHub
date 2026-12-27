"use client";

export const LOADER_MEDIA_CLASS =
  "pointer-events-none relative h-32 w-32 select-none object-contain sm:h-36 sm:w-36 md:h-40 md:w-40";

export const LOADER_OVERLAY_CLASS =
  "pointer-events-none fixed inset-0 flex select-none items-center justify-center";

export function LoadingScreen({
  title: _title,
  subtitle: _subtitle,
}: {
  title?: string;
  subtitle?: string;
} = {}) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={`${LOADER_OVERLAY_CLASS} z-50 bg-transparent`}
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
