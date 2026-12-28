"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, ShieldCheck, Terminal, X, XCircle, Zap } from "lucide-react";

export type DeckLineTone = "cmd" | "ok" | "skip" | "fail" | "wait" | "done";

export interface DeckLine {
  id: number;
  ts: string;
  tone: DeckLineTone;
  text: string;
}

export interface CommandDeckStats {
  ok: number;
  skip: number;
  fail: number;
}

export interface CommandDeckState {
  open: boolean;
  mode: "buzz" | "verify";
  title: string;
  busy: boolean;
  finished: boolean;
  aborted?: boolean;
  current: number;
  total: number;
  stats: CommandDeckStats;
  lines: DeckLine[];
  startedAt: number;
  summary?: string;
}

export function createDeckLine(id: number, text: string, tone: DeckLineTone = "cmd"): DeckLine {
  const now = new Date();
  const ts = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  return { id, ts, tone, text };
}

export function CommandDeckModal({
  state,
  onAbortAndClose,
  onClose,
  actionHref,
  actionLabel,
}: {
  state: CommandDeckState;
  onAbortAndClose: () => void;
  onClose: () => void;
  actionHref?: string;
  actionLabel?: string;
}) {
  const [confirmExit, setConfirmExit] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const stayBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!state.open) {
      setConfirmExit(false);
      setElapsedSec(0);
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [state.open]);

  useEffect(() => {
    if (!state.open || !state.busy) return;
    const tick = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [state.busy, state.open, state.startedAt]);

  useEffect(() => {
    if (!state.open || !state.busy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [state.busy, state.open]);

  useEffect(() => {
    if (!state.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (state.busy) {
          setConfirmExit(true);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, state.busy, state.open]);

  useEffect(() => {
    if (confirmExit) {
      stayBtnRef.current?.focus();
    }
  }, [confirmExit]);

  if (!state.open) return null;

  const pct =
    state.total > 0
      ? Math.min(100, Math.round((state.current / state.total) * 100))
      : state.finished
        ? 100
        : state.busy
          ? 6
          : 0;

  const elapsedStr = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(
    elapsedSec % 60
  ).padStart(2, "0")}`;

  // Show only the latest 4 rolling lines — older commands slide upward out of the viewport.
  const visibleLines = state.lines.slice(-4);

  const requestExit = () => {
    if (state.busy) {
      setConfirmExit(true);
    } else {
      onClose();
    }
  };

  const toneBadge: Record<DeckLineTone, { tag: string; cls: string; textCls: string }> = {
    cmd: { tag: "EXEC", cls: "bg-zinc-800 text-zinc-200", textCls: "text-zinc-200" },
    wait: { tag: "WAIT", cls: "bg-cyan-400/15 text-cyan-300", textCls: "text-cyan-200" },
    ok: { tag: "OK  ", cls: "bg-emerald-400/15 text-emerald-300", textCls: "text-emerald-200" },
    skip: { tag: "SKIP", cls: "bg-sky-400/15 text-sky-300", textCls: "text-sky-200" },
    fail: { tag: "FAIL", cls: "bg-rose-400/15 text-rose-300", textCls: "text-rose-200" },
    done: { tag: "DONE", cls: "bg-indigo-400/15 text-indigo-300", textCls: "text-white font-semibold" },
  };

  const okLabel = state.mode === "verify" ? "Done Today" : "Success";
  const skipLabel = state.mode === "verify" ? "Pending Buzz" : "Skipped";
  const failLabel = state.mode === "verify" ? "Errors" : "Failed";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="command-deck-title"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestExit();
      }}
    >
      <div
        className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950 shadow-[0_32px_96px_rgba(0,0,0,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Ambient Hairline Accent */}
        <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400/70 via-indigo-400/80 to-emerald-400/70" />

        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 px-6 pb-4 pt-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${
                state.aborted
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  : state.finished
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                    : "border-cyan-500/30 bg-cyan-500/10 text-cyan-300"
              }`}
            >
              {state.aborted ? (
                <XCircle size={20} />
              ) : state.finished ? (
                <CheckCircle2 size={20} />
              ) : state.mode === "verify" ? (
                <ShieldCheck size={20} />
              ) : (
                <Zap size={20} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="command-deck-title" className="truncate text-lg font-semibold tracking-tight text-white">
                  {state.title}
                </h2>
                {state.busy && (
                  <span className="inline-flex h-2 w-2 shrink-0 animate-pulse rounded-full bg-cyan-400" />
                )}
              </div>
              <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                {state.busy
                  ? `Running live · ${elapsedStr}`
                  : state.aborted
                    ? "Exited early"
                    : `Completed in ${elapsedStr}`}
                {state.total > 0 && ` · ${state.current} / ${state.total} wallets`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={requestExit}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-600 hover:text-white"
          >
            <X size={17} />
          </button>
        </div>

        {/* Percentage Gauge Section */}
        <div className="px-6 pb-5">
          <div className="mb-2.5 flex items-end justify-between gap-3">
            <div className="flex items-baseline gap-1.5">
              <span className="text-4xl font-semibold tracking-tight text-white tabular-nums sm:text-5xl">
                {pct}
              </span>
              <span className="text-lg font-medium text-zinc-500">%</span>
            </div>
            <span className="font-[family-name:var(--font-mono)] text-[11px] uppercase tracking-wider text-zinc-500">
              {state.busy ? "Executing" : state.aborted ? "Stopped" : "Complete"}
            </span>
          </div>

          <div className="relative h-2.5 overflow-hidden rounded-full bg-zinc-900">
            <div
              className={`relative h-full overflow-hidden rounded-full transition-all duration-300 ease-out ${
                state.aborted
                  ? "bg-rose-500/80"
                  : "bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400"
              }`}
              style={{ width: `${pct}%` }}
            >
              {state.busy && (
                <div className="animate-bar-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
              )}
            </div>
          </div>

          {/* 3 Compact Live Counters */}
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-zinc-800/80 bg-black/60 px-3.5 py-2.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                {okLabel}
              </div>
              <div className="mt-0.5 text-lg font-semibold text-emerald-300 tabular-nums">
                {state.stats.ok}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-black/60 px-3.5 py-2.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                {skipLabel}
              </div>
              <div className="mt-0.5 text-lg font-semibold text-sky-300 tabular-nums">
                {state.stats.skip}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800/80 bg-black/60 px-3.5 py-2.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                {failLabel}
              </div>
              <div className="mt-0.5 text-lg font-semibold text-rose-300 tabular-nums">
                {state.stats.fail}
              </div>
            </div>
          </div>
        </div>

        {/* Rolling 4-Line Command Prompt Terminal */}
        <div className="mx-6 mb-5 overflow-hidden rounded-2xl border border-zinc-800 bg-black">
          <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-900/70 px-4 py-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
            <span className="inline-flex items-center gap-2">
              <Terminal size={12} className="text-cyan-300" />
              <span>
                hub@4dlabs:~$ <span className="text-zinc-200">{state.mode === "verify" ? "verify --live" : "buzz --execute"}</span>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-zinc-500">
              {state.busy && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />}
              {state.busy ? "Live feed" : "Idle"}
            </span>
          </div>

          <div
            role="log"
            aria-live="polite"
            aria-label="Live command stream"
            className="cmd-terminal-mask pointer-events-none flex h-[126px] select-none flex-col justify-end gap-2 overflow-hidden px-4 py-3 font-[family-name:var(--font-mono)] text-[11px]"
          >
            {visibleLines.length === 0 ? (
              <div className="animate-cmd-slide-up flex items-center gap-2 text-zinc-500">
                <span className="text-cyan-400">&gt;</span>
                <span>Initializing runner stream...</span>
              </div>
            ) : (
              visibleLines.map((line) => {
                const badge = toneBadge[line.tone];
                return (
                  <div
                    key={line.id}
                    className="animate-cmd-slide-up flex min-w-0 items-center gap-2 leading-snug"
                  >
                    <span className="hidden shrink-0 text-[10px] text-zinc-600 sm:inline">
                      [{line.ts}]
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold tracking-wider ${badge.cls}`}
                    >
                      {badge.tag}
                    </span>
                    <span className={`min-w-0 flex-1 truncate ${badge.textCls}`}>
                      {line.text}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 bg-zinc-950/95 px-6 py-4">
          <span className="min-w-0 truncate text-xs text-zinc-400">
            {state.summary ||
              (state.busy
                ? "Background clicks are locked while running."
                : "Session finished.")}
          </span>

          <div className="flex items-center gap-2">
            {state.finished && actionHref && actionLabel && (
              <Link
                href={actionHref}
                prefetch={false}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-800"
              >
                {actionLabel} <ArrowUpRight size={13} />
              </Link>
            )}
            <button
              type="button"
              onClick={requestExit}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                state.busy
                  ? "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:text-white"
                  : "bg-white text-black hover:bg-zinc-200"
              }`}
            >
              {state.busy ? "Exit" : "Done"}
            </button>
          </div>
        </div>

        {/* In-Modal Exit Confirmation Overlay */}
        {confirmExit && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-exit-title"
            className="absolute inset-0 z-20 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
          >
            <div className="w-full max-w-sm rounded-2xl border border-zinc-700 bg-zinc-950 p-6 text-center shadow-2xl">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300">
                <XCircle size={22} />
              </div>
              <h3 id="confirm-exit-title" className="text-lg font-semibold text-white">
                Are you sure you want to exit?
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                {state.mode === "verify" ? "Verification" : "Buzz"} is still running. Leaving now will stop live progress tracking.
              </p>
              <div className="mt-5 flex items-center justify-center gap-2.5">
                <button
                  ref={stayBtnRef}
                  type="button"
                  onClick={() => setConfirmExit(false)}
                  className="rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black transition hover:bg-zinc-200"
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmExit(false);
                    onAbortAndClose();
                  }}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-5 py-2.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
                >
                  Exit
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
