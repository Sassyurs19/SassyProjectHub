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
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[4px]"
    >
      <div className="relative flex flex-col items-center">
        <div className="animate-pulse-ring pointer-events-none absolute -inset-8 rounded-full bg-white/[0.08] blur-2xl" />
        <img
          src="/logo.png"
          alt="SassyProject Hub"
          className="animate-float-logo relative h-24 w-24 object-contain drop-shadow-[0_14px_30px_rgba(255,255,255,0.24)] sm:h-28 sm:w-28"
        />
        <div className="animate-shadow-pulse mt-3 h-1.5 w-14 rounded-full bg-white/30 blur-sm" />
      </div>
    </div>
  );
}
