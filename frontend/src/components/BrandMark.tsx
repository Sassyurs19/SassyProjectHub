"use client";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-950 p-1 sm:h-9 sm:w-9">
        <img
          src="/logo.png"
          alt="SassyProject Hub"
          className="h-full w-full object-contain drop-shadow-[0_1px_6px_rgba(255,255,255,0.18)]"
        />
      </span>
      <span className="flex items-center gap-1.5">
        <span className="text-sm font-semibold tracking-tight text-white sm:text-[15px]">
          SassyProject
        </span>
        {!compact && (
          <span className="rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase tracking-widest text-zinc-300">
            Hub
          </span>
        )}
      </span>
    </span>
  );
}
