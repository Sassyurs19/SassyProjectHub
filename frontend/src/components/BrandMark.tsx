"use client";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5 select-none">
      <img
        src="/brand-icon.png"
        alt="SassyProject Hub"
        className="h-8 w-8 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.22)] sm:h-9 sm:w-9"
      />
      <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-white sm:text-[15px]">
        SassyProject
        {!compact && <span className="ml-1 font-medium text-zinc-400">Hub</span>}
      </span>
    </span>
  );
}
