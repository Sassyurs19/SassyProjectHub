"use client";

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
      className="pointer-events-none fixed inset-0 z-50 flex select-none items-center justify-center bg-black/60 backdrop-blur-[3px]"
    >
      <div className="pointer-events-none relative flex select-none flex-col items-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-4 rounded-full bg-white/[0.06] blur-xl"
        />
        <video
          src="/loading-loop.mp4"
          poster="/logo.png"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          controls={false}
          disablePictureInPicture
          className="pointer-events-none relative h-16 w-16 select-none object-contain mix-blend-screen sm:h-20 sm:w-20"
        />
      </div>
    </div>
  );
}
