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
      className="pointer-events-none fixed inset-0 z-50 flex select-none flex-col items-center justify-center bg-black/50 backdrop-blur-[3px]"
    >
      <div className="pointer-events-none relative flex select-none flex-col items-center">
        <div
          aria-hidden="true"
          className="animate-pulse-ring pointer-events-none absolute -inset-5 rounded-full bg-white/[0.07] blur-xl"
        />
        <img
          src="/logo.png"
          alt="Project Hub"
          draggable={false}
          className="animate-float-logo pointer-events-none relative h-14 w-14 select-none object-contain drop-shadow-[0_8px_20px_rgba(255,255,255,0.22)] sm:h-16 sm:w-16"
        />
        <div
          aria-hidden="true"
          className="animate-shadow-pulse pointer-events-none mt-2 h-1 w-9 rounded-full bg-white/25 blur-sm"
        />
      </div>
    </div>
  );
}
