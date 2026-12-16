"use client";

import { useEffect, useRef } from "react";
import { Terminal, X } from "lucide-react";

export function RunPanel({ lines, busy, close, progress }: {
  lines: string[];
  busy: boolean;
  close: () => void;
  progress: { current: number; total: number };
}) {
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines]);
  if (!lines.length) return null;
  return (
    <section className="hub-card overflow-hidden font-mono text-xs">
      <div className="hub-head bg-zinc-900 px-4 py-3">
        <span className="flex items-center gap-2"><Terminal size={16} />
          {busy ? "Running" : "Session ended"} · {progress.current} / {progress.total}
        </span>
        {!busy && <button onClick={close} aria-label="Close activity panel"><X size={17} /></button>}
      </div>
      <progress aria-label="Wallet progress" value={progress.current} max={progress.total || 1}
        className="block h-1 w-full accent-emerald-400" />
      <div ref={log} role="log" aria-label="Live activity" tabIndex={0}
        className="max-h-56 space-y-1 overflow-y-auto bg-black p-4 leading-5">
        {lines.map((line, i) => <div key={i} className={/failed|error|interrupted/i.test(line) ? "break-words text-rose-300" : "break-words text-emerald-200"}>
          <span aria-hidden className="text-zinc-500">$ </span>{line.replace(/^> /, "")}
        </div>)}
      </div>
    </section>
  );
}
