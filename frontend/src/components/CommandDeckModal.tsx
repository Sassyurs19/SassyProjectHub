"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Lock, X, XCircle } from "lucide-react";

import { ProjectLogo } from "./ProjectLogo";

export type DeckLineTone = "cmd" | "ok" | "skip" | "fail" | "wait" | "done";

export interface DeckLine {
  id: number;
  ts: string;
  tone: DeckLineTone;
  tag: string;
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
  projectSlug?: string;
  region?: string;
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

export function createDeckLine(
  id: number,
  text: string,
  tone: DeckLineTone = "cmd",
  tag = "proc"
): DeckLine {
  const now = new Date();
  const ts = `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;
  return { id, ts, tone, tag, text };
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
          ? 5
          : 0;

  const elapsedStr = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(
    elapsedSec % 60
  ).padStart(2, "0")}`;

  // Always show only the latest 4 rolling stdout rows moving upward out of frame.
  const visibleLines = state.lines.slice(-4);
  const slug = state.projectSlug || "4dlabs";
  const region = state.region || "ASN";
  const invocation =
    state.mode === "verify"
      ? `hub verify --project ${slug} --source dapp,bsc --count ${state.total || 0}`
      : `hub buzz --project ${slug} --region ${region} --count ${state.total || 0}`;

  const requestExit = () => {
    if (state.busy) {
      setConfirmExit(true);
    } else {
      onClose();
    }
  };

  const glyphStyle: Record<
    DeckLineTone,
    { glyph: string; glyphCls: string; tagCls: string; textCls: string }
  > = {
    cmd: { glyph: "›", glyphCls: "text-zinc-500", tagCls: "text-zinc-500", textCls: "text-zinc-300" },
    wait: { glyph: "~", glyphCls: "text-amber-300", tagCls: "text-amber-300/90", textCls: "text-amber-100" },
    ok: { glyph: "✓", glyphCls: "text-emerald-400", tagCls: "text-emerald-400", textCls: "text-zinc-100" },
    skip: { glyph: "·", glyphCls: "text-sky-400", tagCls: "text-sky-400", textCls: "text-zinc-300" },
    fail: { glyph: "✗", glyphCls: "text-rose-400", tagCls: "text-rose-400", textCls: "text-rose-200" },
    done: {
      glyph: "✔",
      glyphCls: "text-emerald-400",
      tagCls: "text-emerald-300",
      textCls: "font-semibold text-white",
    },
  };

  const okLabel = state.mode === "verify" ? "Done Today" : "Confirmed";
  const skipLabel = state.mode === "verify" ? "Pending Buzz" : "Skipped";
  const failLabel = state.mode === "verify" ? "Errors" : "Failed";

  const statusPill = state.aborted
    ? { label: "STOPPED", cls: "border-rose-500/35 bg-rose-500/10 text-rose-300", dot: "bg-rose-400" }
    : state.busy
      ? { label: "LIVE", cls: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300", dot: "bg-emerald-400 animate-pulse" }
      : { label: "DONE", cls: "border-zinc-700 bg-zinc-900 text-zinc-200", dot: "bg-emerald-400" };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="command-deck-title"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestExit();
      }}
    >
      <div
        className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#050507] shadow-[0_28px_90px_rgba(0,0,0,0.96)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle monochrome top sheen */}
        <div className="h-px w-full bg-gradient-to-r from-transparent via-white/35 to-transparent" />

        {/* Modal Header with Real Project Emblem */}
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800/70 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-black p-2">
              <ProjectLogo slug={slug} adapter={slug} name={state.title} />
              {state.finished && !state.aborted && (
                <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-black bg-emerald-400 text-black">
                  <Check size={10} strokeWidth={3} />
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="command-deck-title"
                  className="truncate text-base font-semibold tracking-tight text-white sm:text-lg"
                >
                  {state.title}
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase tracking-wider ${statusPill.cls}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusPill.dot}`} />
                  {statusPill.label}
                </span>
              </div>
              <p className="mt-0.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                {state.busy
                  ? `Elapsed ${elapsedStr}`
                  : state.aborted
                    ? `Exited early · ${elapsedStr}`
                    : `Finished in ${elapsedStr}`}
                {state.total > 0 && ` · ${state.current} / ${state.total} wallets`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={requestExit}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition hover:border-zinc-600 hover:text-white"
          >
            <X size={16} />
          </button>
        </div>

        {/* Crisp Progress Telemetry + Hairline Counter Strip */}
        <div className="space-y-4 px-5 pb-4 pt-4 sm:px-6">
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                {state.mode === "verify"
                  ? "BSC Mainnet · dapp.4dlabs.space sync"
                  : `BSC Mainnet · Check-in (${region})`}
              </span>
              <span className="font-[family-name:var(--font-mono)] text-xl font-bold tabular-nums text-white sm:text-2xl">
                {pct}%
              </span>
            </div>

            <div className="relative h-1.5 overflow-hidden rounded-full bg-zinc-900">
              <div
                className={`relative h-full overflow-hidden rounded-full transition-all duration-300 ease-out ${
                  state.aborted
                    ? "bg-rose-500/80"
                    : state.finished
                      ? "bg-emerald-400"
                      : "bg-white"
                }`}
                style={{ width: `${pct}%` }}
              >
                {state.busy && (
                  <div className="animate-bar-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-black/25 to-transparent" />
                )}
              </div>
            </div>
          </div>

          {/* 3-Column Connected Telemetry Cells */}
          <div className="grid grid-cols-3 divide-x divide-zinc-800/80 overflow-hidden rounded-xl border border-zinc-800/80 bg-black/75">
            <div className="px-3.5 py-2.5">
              <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                {okLabel}
              </div>
              <div className="mt-0.5 font-[family-name:var(--font-mono)] text-base font-semibold tabular-nums text-emerald-300 sm:text-lg">
                {state.stats.ok}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                {skipLabel}
              </div>
              <div className="mt-0.5 font-[family-name:var(--font-mono)] text-base font-semibold tabular-nums text-sky-300 sm:text-lg">
                {state.stats.skip}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                {failLabel}
              </div>
              <div className="mt-0.5 font-[family-name:var(--font-mono)] text-base font-semibold tabular-nums text-rose-300 sm:text-lg">
                {state.stats.fail}
              </div>
            </div>
          </div>
        </div>

        {/* Realistic Developer Shell Terminal (Rolling 4-Line Non-Clickable Stream) */}
        <div className="mx-5 mb-5 overflow-hidden rounded-xl border border-zinc-800/90 bg-[#020203] shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] sm:mx-6">
          {/* Terminal Window Chrome */}
          <div className="flex items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#0c0c0f] px-3.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500/75" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400/75" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/75" />
              </div>
              <span className="truncate font-[family-name:var(--font-mono)] text-[10.5px] text-zinc-400">
                sassy@hub:~/workspaces/{slug} — zsh
              </span>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
              {state.busy && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />}
              {state.busy ? "tty0 · live" : state.aborted ? "SIGINT" : "exit 0"}
            </span>
          </div>

          {/* Non-clickable Rolling Stdout Screen */}
          <div
            role="log"
            aria-live="polite"
            aria-label="Live command stream"
            className="pointer-events-none select-none space-y-2 px-3.5 py-3 font-[family-name:var(--font-mono)] text-[11px] leading-[1.55] sm:px-4"
          >
            {/* Active Command Invocation */}
            <div className="truncate border-b border-zinc-900/90 pb-2 text-zinc-300">
              <span className="text-emerald-400">➜</span>{" "}
              <span className="text-zinc-500">~/{slug} $</span>{" "}
              <span className="text-white">{invocation}</span>
            </div>

            {/* Rolling 4-Line Stdout Viewport */}
            <div className="flex h-[96px] flex-col justify-end gap-1.5 overflow-hidden">
              {visibleLines.length === 0 ? (
                <div className="animate-cmd-slide-up flex items-center gap-2 text-zinc-500">
                  <span className="text-zinc-600">--:--:--</span>
                  <span className="text-zinc-400">›</span>
                  <span>awaiting telemetry stream...</span>
                </div>
              ) : (
                visibleLines.map((line) => {
                  const st = glyphStyle[line.tone];
                  return (
                    <div
                      key={line.id}
                      className="animate-cmd-slide-up flex min-w-0 items-center gap-2"
                    >
                      <span className="hidden shrink-0 text-[10px] tabular-nums text-zinc-600 sm:inline">
                        {line.ts}
                      </span>
                      <span className={`w-3 shrink-0 text-center font-bold ${st.glyphCls}`}>
                        {st.glyph}
                      </span>
                      <span
                        className={`w-[58px] shrink-0 truncate text-[10px] ${st.tagCls}`}
                      >
                        {line.tag}
                      </span>
                      <span className={`min-w-0 flex-1 truncate ${st.textCls}`}>
                        {line.text}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Live Shell Cursor Line */}
            <div className="flex items-center gap-2 border-t border-zinc-900/90 pt-2 text-[10.5px]">
              <span className="text-emerald-400">➜</span>
              <span className="text-zinc-500">~/{slug}</span>
              {state.busy ? (
                <span className="inline-block h-3.5 w-1.5 animate-pulse bg-zinc-200 align-middle" />
              ) : state.aborted ? (
                <span className="text-rose-400">terminated (SIGINT)</span>
              ) : (
                <span className="text-emerald-400">process exited cleanly (0)</span>
              )}
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/70 bg-black/60 px-5 py-3.5 sm:px-6">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-[family-name:var(--font-mono)] text-[10.5px] text-zinc-500">
            {state.busy && <Lock size={11} className="shrink-0 text-zinc-500" />}
            <span className="truncate">
              {state.summary ||
                (state.busy
                  ? "Background navigation locked during execution"
                  : "Session complete.")}
            </span>
          </span>

          <div className="flex items-center gap-2">
            {state.finished && actionHref && actionLabel && (
              <Link
                href={actionHref}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-xs font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-900"
              >
                {actionLabel} <ArrowUpRight size={13} />
              </Link>
            )}
            <button
              type="button"
              onClick={requestExit}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                state.busy
                  ? "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600 hover:text-white"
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
            <div className="w-full max-w-sm rounded-2xl border border-zinc-700 bg-[#070709] p-6 text-center shadow-2xl">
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
