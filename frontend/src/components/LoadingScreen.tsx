"use client";

export function LoadingScreen({
  title = "SASSYPROJECT HUB",
  subtitle = "SYNCING ENCRYPTED WORKSPACE...",
}: {
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/45 px-6 backdrop-blur-[3px]">
      {/* Free-floating mascot without surrounding circles */}
      <div className="relative mb-7 flex flex-col items-center">
        <div className="animate-pulse-ring pointer-events-none absolute -inset-6 rounded-full bg-white/[0.08] blur-2xl" />
        <img
          src="/logo.png"
          alt="SassyProject Hub"
          className="animate-float-logo relative h-28 w-28 object-contain drop-shadow-[0_12px_28px_rgba(255,255,255,0.22)]"
        />
        {/* Subtle hover shadow beneath mascot */}
        <div className="mt-2 h-1.5 w-14 rounded-full bg-white/20 blur-sm" />
      </div>

      {/* Brand + Status */}
      <div className="text-center">
        <div className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-[0.38em] text-white">
          {title}
        </div>
        <div className="mt-2.5 flex items-center justify-center gap-2 font-[family-name:var(--font-mono)] text-[11px] tracking-[0.2em] text-zinc-300">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          <span>{subtitle}</span>
        </div>
      </div>

      {/* Sleek Render/Nothing scanning line */}
      <div className="mt-6 h-[2px] w-64 overflow-hidden rounded-full bg-white/10">
        <div className="animate-scan-bar h-full w-24 rounded-full bg-gradient-to-r from-transparent via-white to-white shadow-[0_0_12px_rgba(255,255,255,0.8)]" />
      </div>
    </div>
  );
}
