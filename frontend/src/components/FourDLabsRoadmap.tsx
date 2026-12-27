"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Coins, Compass, Flame, Sparkles } from "lucide-react";

interface RoadmapPhase {
  step: string;
  windowLabel: string;
  title: string;
  description: string;
  targetStartIso: string;
  targetEndIso?: string;
  tag: string;
}

const SEASON_1_START_MS = Date.UTC(2026, 11, 1, 0, 0, 0); // Dec 1, 2026
const SEASON_1_END_MS = Date.UTC(2026, 11, 31, 23, 59, 59); // Est. end of Dec 2026
const EARLY_ACCESS_MS = Date.UTC(2027, 0, 1, 0, 0, 0); // Jan 1, 2027
const TOKEN_LAUNCH_MS = Date.UTC(2027, 2, 1, 0, 0, 0); // Est. Mar 2027
const SEASON_3_MS = Date.UTC(2027, 3, 1, 0, 0, 0); // Est. Apr 2027

const ROADMAP_PHASES: RoadmapPhase[] = [
  {
    step: "01",
    windowLabel: "Late December 2026",
    title: "Season 1",
    description: "Expected to conclude in the last week of December.",
    targetStartIso: "2026-12-01T00:00:00Z",
    targetEndIso: "2026-12-31T23:59:59Z",
    tag: "CURRENT",
  },
  {
    step: "02",
    windowLabel: "December 2026",
    title: "Season 2",
    description: "Season 2 is arriving this month.",
    targetStartIso: "2026-12-31T23:59:59Z",
    tag: "NEXT",
  },
  {
    step: "03",
    windowLabel: "January – February 2027",
    title: "Early Access / Mainnet",
    description: "Either an Early Access phase or the Mainnet launch is expected.",
    targetStartIso: "2027-01-01T00:00:00Z",
    targetEndIso: "2027-02-28T23:59:59Z",
    tag: "UPCOMING",
  },
  {
    step: "04",
    windowLabel: "March 2027",
    title: "$4D Token Launch",
    description: "$4D issued; eligible users can claim and participate in staking.",
    targetStartIso: "2027-03-01T00:00:00Z",
    tag: "TGE",
  },
  {
    step: "05",
    windowLabel: "April – May 2027 (Q2)",
    title: "Season 3",
    description: "Season 3 is scheduled to take place.",
    targetStartIso: "2027-04-01T00:00:00Z",
    targetEndIso: "2027-05-31T23:59:59Z",
    tag: "SCHEDULED",
  },
];

function formatDaysHours(targetMs: number, nowMs: number): {
  days: number;
  hours: number;
  ended: boolean;
  label: string;
} {
  const diff = targetMs - nowMs;
  if (diff <= 0) return { days: 0, hours: 0, ended: true, label: "Live / Done" };
  const totalHours = Math.floor(diff / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return {
    days,
    hours,
    ended: false,
    label: days > 0 ? `${days}d ${hours}h` : `${hours}h`,
  };
}

export function getFourDLabsCountdownSummary(nowMs: number = Date.now()) {
  const s1 = formatDaysHours(SEASON_1_END_MS, nowMs);
  const token = formatDaysHours(TOKEN_LAUNCH_MS, nowMs);
  const s1Total = Math.max(1, SEASON_1_END_MS - SEASON_1_START_MS);
  const s1Progress = Math.min(100, Math.max(0, Math.round(((nowMs - SEASON_1_START_MS) / s1Total) * 100)));
  const s1Active = nowMs < SEASON_1_END_MS;
  return { s1, token, s1Progress, s1Active };
}

export function FourDLabsRoadmap() {
  const [nowMs, setNowMs] = useState<number>(0);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const ready = nowMs > 0;
  const refMs = ready ? nowMs : SEASON_1_START_MS;
  const { s1, token, s1Progress, s1Active } = getFourDLabsCountdownSummary(refMs);
  const earlyAccess = formatDaysHours(EARLY_ACCESS_MS, refMs);
  const season3 = formatDaysHours(SEASON_3_MS, refMs);

  return (
    <section
      aria-label="4DLabs Roadmap"
      className="relative overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#050507]/95 shadow-[0_18px_60px_rgba(0,0,0,0.65)] backdrop-blur-xl"
    >
      {/* Subtle monochrome top sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-white/[0.04] blur-3xl"
      />

      {/* Top Roadmap Strip / Countdowns */}
      <div className="relative p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-black text-white">
              <Compass className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight text-white">
                  4dLabs Roadmap
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  {s1Active ? "Season 1" : "Season 2"}
                </span>
              </div>
              <p className="font-[family-name:var(--font-mono)] text-[10px] tracking-[0.14em] text-zinc-500">
                BUILD · EARN · GROW
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-black px-3 py-1.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-300 transition hover:border-zinc-700 hover:text-white"
          >
            {expanded ? "Hide timeline" : "View timeline"}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {/* 3 Live Countdown Tiles */}
        <div className="grid gap-[1px] overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/70 sm:grid-cols-3">
          <div className="bg-black/90 p-3.5">
            <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
              <span>{s1Active ? "Season 1 Ends (Est.)" : "Season 1 Status"}</span>
              <Flame className="h-3.5 w-3.5 text-zinc-300" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-[family-name:var(--font-mono)] text-xl font-bold tabular-nums text-white">
                {s1.ended ? "Concluded" : `${s1.days}d`}
              </span>
              {!s1.ended && (
                <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                  {s1.hours}h left · Late Dec 2026
                </span>
              )}
            </div>
            <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full rounded-full bg-gradient-to-r from-zinc-400 to-white transition-all"
                style={{ width: `${s1Progress}%` }}
              />
            </div>
          </div>

          <div className="bg-black/90 p-3.5">
            <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
              <span>Season 2 &amp; Early Access</span>
              <Sparkles className="h-3.5 w-3.5 text-zinc-300" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-[family-name:var(--font-mono)] text-xl font-bold tabular-nums text-white">
                {earlyAccess.ended ? "Window Open" : `${earlyAccess.days}d`}
              </span>
              <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                {earlyAccess.ended ? "Jan – Feb 2027" : `${earlyAccess.hours}h · to Jan 2027`}
              </span>
            </div>
            <div className="mt-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
              Season 2 arriving Dec 2026
            </div>
          </div>

          <div className="relative bg-gradient-to-br from-zinc-950 via-black to-zinc-900/80 p-3.5">
            <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
              <span>$4D Token Launch (Est.)</span>
              <Coins className="h-3.5 w-3.5 text-white" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-[family-name:var(--font-mono)] text-xl font-bold tabular-nums text-white">
                {token.ended ? "Live Window" : `${token.days}d`}
              </span>
              <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                {token.ended ? "March 2027" : `${token.hours}h · Mar 2027`}
              </span>
            </div>
            <div className="mt-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
              Claim &amp; staking for eligible users
            </div>
          </div>
        </div>
      </div>

      {/* Aesthetic Vertical Glowing Timeline */}
      {expanded && (
        <div className="border-t border-zinc-800/70 bg-black/50 px-4 py-5 sm:px-6">
          <div className="relative space-y-3">
            {/* Vertical glowing spine */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-4 left-[17px] top-4 w-px bg-gradient-to-b from-white via-zinc-700 to-zinc-900"
            />

            {ROADMAP_PHASES.map((phase) => {
              const targetMs = Date.parse(phase.targetEndIso ?? phase.targetStartIso);
              const startMs = Date.parse(phase.targetStartIso);
              const isCurrent =
                (phase.step === "01" && refMs < SEASON_1_END_MS) ||
                (phase.step === "02" && refMs >= SEASON_1_END_MS && refMs < EARLY_ACCESS_MS) ||
                (phase.step === "03" && refMs >= EARLY_ACCESS_MS && refMs < TOKEN_LAUNCH_MS) ||
                (phase.step === "04" && refMs >= TOKEN_LAUNCH_MS && refMs < SEASON_3_MS) ||
                (phase.step === "05" && refMs >= SEASON_3_MS);
              const isDone =
                phase.step === "01"
                  ? refMs >= SEASON_1_END_MS
                  : Boolean(phase.targetEndIso && refMs > targetMs);
              const isToken = phase.step === "04";

              let countdownText = "";
              if (phase.step === "01") {
                countdownText = s1.ended ? "Completed" : `${s1.days}d left`;
              } else if (phase.step === "02") {
                countdownText = s1Active ? "Arriving this month" : "Active";
              } else if (phase.step === "03") {
                countdownText = earlyAccess.ended ? "Active window" : `In ${earlyAccess.days}d`;
              } else if (phase.step === "04") {
                countdownText = token.ended ? "Active window" : `In ${token.days}d`;
              } else if (phase.step === "05") {
                countdownText = season3.ended ? "Active window" : `In ${season3.days}d`;
              }

              return (
                <div key={phase.step} className="relative flex items-stretch gap-3.5 sm:gap-4">
                  {/* Numbered Circle Node */}
                  <div className="relative z-10 flex shrink-0 items-center">
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-full border font-[family-name:var(--font-mono)] text-[11px] font-bold transition ${
                        isCurrent
                          ? "border-white bg-white text-black shadow-[0_0_18px_rgba(255,255,255,0.45)]"
                          : isDone
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : isToken
                              ? "border-zinc-500 bg-zinc-900 text-white"
                              : "border-zinc-800 bg-black text-zinc-400"
                      }`}
                    >
                      {phase.step}
                    </span>
                  </div>

                  {/* Milestone Card (Date | Title & Description) */}
                  <div
                    className={`flex flex-1 flex-col gap-2 rounded-xl border p-3.5 transition sm:flex-row sm:items-center sm:gap-5 ${
                      isCurrent
                        ? "border-white/30 bg-gradient-to-r from-zinc-900/95 to-black"
                        : isToken
                          ? "border-zinc-700/80 bg-zinc-950/90"
                          : "border-zinc-800/70 bg-zinc-950/70 hover:border-zinc-700/80"
                    }`}
                  >
                    <div className="sm:w-44 sm:shrink-0 sm:border-r sm:border-zinc-800/80 sm:pr-4">
                      <div className="text-xs font-semibold text-white">{phase.windowLabel}</div>
                      <div
                        className={`mt-1 inline-flex rounded-full px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] ${
                          isCurrent
                            ? "bg-white/15 text-white"
                            : isDone
                              ? "bg-emerald-500/10 text-emerald-300"
                              : isToken
                                ? "bg-zinc-800 text-zinc-100"
                                : "bg-zinc-900 text-zinc-400"
                        }`}
                      >
                        {countdownText}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-white">{phase.title}</h3>
                        <span
                          className={`rounded border px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold tracking-wider ${
                            isCurrent
                              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                              : isToken
                                ? "border-white/30 bg-white/10 text-white"
                                : "border-zinc-800 bg-black text-zinc-500"
                          }`}
                        >
                          {isDone ? "DONE" : phase.tag}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                        {phase.description}
                      </p>
                      {!isDone && startMs > nowMs && isToken && (
                        <p className="mt-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                          Countdown targets start of March 2027 (exact TGE date TBA).
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent to-zinc-800" />
            <span className="font-[family-name:var(--font-mono)] text-[10px] tracking-[0.26em] text-zinc-400">
              BUILD · EARN · GROW
            </span>
            <div className="h-px flex-1 bg-gradient-to-l from-transparent to-zinc-800" />
          </div>
          <p className="mt-2 text-center font-[family-name:var(--font-mono)] text-[9.5px] text-zinc-600">
            Estimated UTC countdowns based on published monthly roadmap windows.
          </p>
        </div>
      )}
    </section>
  );
}
