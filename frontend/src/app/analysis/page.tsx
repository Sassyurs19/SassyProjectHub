"use client";

import "../mobile-reports.css";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import Link from "next/link";
import { Ban, ChevronDown, RefreshCw, Search } from "lucide-react";
import { RunPanel } from "@/components/RunPanel";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  AnalysisOverview,
  fetchAnalysis,
  fetchMe,
  getCachedData,
  getCachedMe,
  streamVerifyProject,
  UserProfile,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

function shortAddr(addr?: string) {
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function fmtPts(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return Number.isInteger(val) ? String(val) : String(val);
}

export default function AnalysisPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [data, setData] = useState<AnalysisOverview | null>(() =>
    isFirebaseConfigured ? getCachedData<AnalysisOverview>("analysis") : null
  );
  const [loading, setLoading] = useState(() =>
    isFirebaseConfigured ? !getCachedData<AnalysisOverview>("analysis") : true
  );
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [selectedDate, setSelectedDate] = useState("");
  const [query4d, setQuery4d] = useState("");
  const [queryTx, setQueryTx] = useState("");
  const [expanded4d, setExpanded4d] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [me, overview] = await Promise.all([fetchMe(), fetchAnalysis()]);
    setUser(me);
    setData(overview);
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      router.replace("/");
      return;
    }
    const auth = getFirebaseAuth();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        router.replace("/");
        return;
      }
      try {
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load analysis.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [load, router]);

  async function handleSyncPoints() {
    setSyncing(true);
    setError(null);
    setLines(["Connecting to 4DLabs..."]);
    setProgress({ current: 0, total: 0 });
    const print = (value: string) => setLines(prev => [...prev, value]);
    let ended = false;
    try {
      await streamVerifyProject("4dlabs", {}, ev => {
        if (ev.type === "start") {
          setProgress({ current: 0, total: ev.total || 0 });
          print(`Checking ${ev.total} wallets`);
        } else if (ev.type === "progress") {
          print(`[${ev.index}/${ev.total}] ${ev.profile_name}`);
        } else if (ev.type === "result") {
          setProgress(prev => ({ ...prev, current: prev.current + 1 }));
          const status = ev.status === "VerifiedDone" ? "Checked in" :
            ev.status === "VerifiedPending" ? "Pending" : ev.status === "Skipped" ? "Skipped" : "Verification failed";
          print(`${ev.profile_name} · ${status}${ev.website_score != null ? " · " + ev.website_score + " pts" : ""}`);
        } else if (ev.type === "done") {
          ended = true;
          print(`Finished · ${ev.done_today ?? 0} checked in · ${ev.pending_today ?? 0} pending · ${ev.unready ?? 0} unavailable`);
        } else if (ev.type === "error") {
          ended = true;
          print("Verification failed. Retry to check the remaining wallets.");
        }
      });
      if (!ended) print("Sync interrupted before completion.");
      await load();
    } catch {
      print("Refresh failed. Displayed scores may be outdated.");
    } finally {
      setSyncing(false);
    }
  }

  if (loading) return <LoadingScreen />;
  const trend = data?.daily_trend || [];
  const selectedDay = trend.find(d => d.date === selectedDate) ?? trend[trend.length - 1];
  const peak = Math.max(1, ...trend.map(d => d.success + d.failed));
  const fourDProj = data?.projects.find((p) => p.slug === "4dlabs" || p.adapter === "4dlabs");
  const titanXProj = data?.projects.find((p) => p.slug === "titanx" || p.adapter === "titanx");
  const rankings = (data?.leaderboard || [])
    .filter((a) => a.has_private_key && a.metamask_address)
    .map((a, i) => ({ ...a, position: i + 1 }))
    .filter((a) =>
      (a.profile_name + " " + (a.metamask_address || ""))
        .toLowerCase()
        .includes(query4d.trim().toLowerCase())
    );
  const txOverview = data?.titanx_overview;
  const txTrend = txOverview?.daily_trend || [];
  const txPeakVol = Math.max(1, ...txTrend.map((d) => d.volume));
  const txRankings = (txOverview?.leaderboard || [])
    .map((a, i) => ({ ...a, position: i + 1 }))
    .filter((a) =>
      (a.profile_name + " " + (a.metamask_address || ""))
        .toLowerCase()
        .includes(queryTx.trim().toLowerCase())
    );

  return (
    <div className="min-h-screen">
      <Navbar user={user} />
      <main className="hub-main report-phone analysis-phone space-y-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="hub-title">Analysis</h1>
            <p className="hub-muted mt-1">
              Separated project telemetry, 14-day trends &amp; compact leaderboards
            </p>
          </div>
          {data && (
            <div className="flex items-center gap-2 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
              <a
                href="#analysis-4dlabs"
                className="rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-1.5 text-zinc-200 transition hover:border-zinc-700"
              >
                4DLabs
              </a>
              <a
                href="#analysis-titanx"
                className="rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-1.5 text-zinc-200 transition hover:border-zinc-700"
              >
                Titan X
              </a>
            </div>
          )}
        </header>
        {error && <p role="alert" className="text-rose-300">{error}</p>}

        {data && (
          <>
            {/* SECTION 1: 4DLABS ANALYTICS HEADER + TELEMETRY */}
            <section id="analysis-4dlabs" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/70 bg-[#070709]/95 px-4 py-3.5 sm:px-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800/70 bg-black p-1.5">
                    <img src="/4dlabs-logo.png" alt="4DLabs" className="h-full w-full object-contain" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-white">4DLabs · Prelude Analytics</h2>
                      <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase text-emerald-300">
                        Live
                      </span>
                    </div>
                    <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                      {fourDProj?.checked_in_today ?? 0}/{fourDProj?.total_accounts ?? data.kpis.total_profiles} today · {data.kpis.total_score.toLocaleString()} pts · {data.kpis.success_rate}% success
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link href="/project?slug=4dlabs" className="hub-btn text-xs">
                    Workspace →
                  </Link>
                  <button
                    onClick={handleSyncPoints}
                    disabled={syncing || !fourDProj?.total_accounts}
                    className="hub-btn hub-primary text-xs"
                  >
                    <RefreshCw className={syncing ? "animate-spin" : ""} size={14} />
                    {syncing ? "Syncing..." : "Verify & Sync"}
                  </button>
                </div>
              </div>

              <RunPanel lines={lines} progress={progress} busy={syncing} close={() => setLines([])} />

              <div className="report-charts grid gap-4 lg:grid-cols-12">
                <div className="rounded-2xl border border-zinc-800/70 bg-[#070709]/95 p-4 sm:p-5 lg:col-span-6">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                        14-Day Buzz Activity
                      </h3>
                      <p className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                        Confirmed vs failed check-ins (UTC)
                      </p>
                    </div>
                    <div className="flex items-center gap-3 font-[family-name:var(--font-mono)] text-[10px]">
                      <span className="inline-flex items-center gap-1 text-white">
                        <span className="h-2 w-2 rounded-sm bg-white" /> OK
                      </span>
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <span className="h-2 w-2 rounded-sm bg-rose-500" /> FAIL
                      </span>
                    </div>
                  </div>

                  <div className="daily-bars flex h-40 items-end gap-1.5 pt-3 sm:h-48 sm:gap-2">
                    {trend.map((day, idx) => {
                      const total = day.success + day.failed;
                      const successH = Math.round((day.success / peak) * 100);
                      const failedH = Math.round((day.failed / peak) * 100);
                      return (
                        <div key={day.date} className="relative flex flex-1 flex-col items-center gap-1.5">
                          <button
                            type="button"
                            className="absolute inset-0 z-10 sm:hidden"
                            aria-label={`${day.date}, ${day.success} successful, ${day.failed} failed`}
                            aria-pressed={selectedDay?.date === day.date}
                            onClick={() => setSelectedDate(day.date)}
                          />
                          <div className="flex h-32 w-full flex-col justify-end gap-0.5 sm:h-36">
                            {day.failed > 0 && (
                              <div
                                title={`${day.date}: ${day.failed} failed`}
                                className="w-full rounded-t bg-rose-500/80"
                                style={{ height: `${Math.max(4, failedH)}%` }}
                              />
                            )}
                            {day.success > 0 ? (
                              <div
                                title={`${day.date}: ${day.success} success (+${day.score} pts)`}
                                className="w-full rounded-t bg-white transition-all"
                                style={{ height: `${Math.max(6, successH)}%` }}
                              />
                            ) : (
                              total === 0 && <div className="h-1 w-full rounded bg-zinc-900" />
                            )}
                          </div>
                          <span
                            className={`font-[family-name:var(--font-mono)] text-[9px] text-zinc-500 ${
                              idx % 2 === 1 ? "hidden sm:inline" : ""
                            }`}
                          >
                            {day.date.slice(5)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {selectedDay && (
                    <div className="day-readout sm:hidden" aria-live="polite">
                      <time dateTime={selectedDay.date}>{selectedDay.date.slice(5)}</time>
                      <span>{selectedDay.success} successful</span>
                      <span className="text-rose-300">{selectedDay.failed} failed</span>
                    </div>
                  )}
                </div>

                {/* Compact Realistic 4DLabs Leaderboard */}
                <div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800/70 bg-[#070709]/95 lg:col-span-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 px-4 py-3">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                        Leaderboard
                      </h3>
                      <p className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                        {rankings.length} wallets · Click row for breakdown
                      </p>
                    </div>
                    <div className="relative w-40 sm:w-44">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
                      <input
                        aria-label="Filter 4DLabs leaderboard"
                        value={query4d}
                        onChange={(e) => setQuery4d(e.target.value)}
                        placeholder="Search..."
                        className="h-7 w-full rounded-lg border border-zinc-800 bg-black pl-7 pr-2 font-[family-name:var(--font-mono)] text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-12 items-center border-b border-zinc-800/60 bg-black/50 px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                    <span className="col-span-1">#</span>
                    <span className="col-span-5">Profile</span>
                    <span className="col-span-2 text-right">Streak</span>
                    <span className="col-span-2 text-center">Today</span>
                    <span className="col-span-2 text-right">Pts</span>
                  </div>

                  <div className="sassy-scroll max-h-[250px] divide-y divide-zinc-800/50 overflow-y-auto">
                    {rankings.map((row) => {
                      const isOpen = expanded4d === row.id;
                      const badgeCls =
                        row.position === 1
                          ? "bg-amber-400/15 text-amber-300 border-amber-400/30"
                          : row.position === 2
                            ? "bg-zinc-300/15 text-zinc-200 border-zinc-400/30"
                            : row.position === 3
                              ? "bg-orange-400/15 text-orange-300 border-orange-400/30"
                              : "text-zinc-500 border-transparent";
                      return (
                        <div key={row.id}>
                          <button
                            type="button"
                            onClick={() => setExpanded4d(isOpen ? null : row.id)}
                            className="grid w-full grid-cols-12 items-center px-3.5 py-2 text-left text-xs tabular-nums transition hover:bg-white/[0.03]"
                          >
                            <span className="col-span-1">
                              <span
                                className={`inline-flex h-5 w-5 items-center justify-center rounded border font-[family-name:var(--font-mono)] text-[10px] font-semibold ${badgeCls}`}
                              >
                                {row.position}
                              </span>
                            </span>
                            <div className="col-span-5 min-w-0 pr-2">
                              <div className="truncate font-medium text-zinc-100">{row.profile_name}</div>
                              <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                                {shortAddr(row.metamask_address)}
                              </div>
                            </div>
                            <span className="col-span-2 text-right font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                              {row.max_streak}d
                            </span>
                            <span className="col-span-2 text-center">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[9px] ${
                                  row.checked_in_today
                                    ? "bg-emerald-500/10 text-emerald-300"
                                    : "bg-zinc-900 text-zinc-500"
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    row.checked_in_today ? "bg-emerald-400" : "bg-zinc-600"
                                  }`}
                                />
                                {row.checked_in_today ? "Done" : "Wait"}
                              </span>
                            </span>
                            <span className="col-span-2 inline-flex items-center justify-end gap-1 font-[family-name:var(--font-mono)] text-[11px] font-semibold text-white">
                              {fmtPts(row.total_score)}
                              <ChevronDown
                                className={`h-3 w-3 text-zinc-600 transition-transform ${
                                  isOpen ? "rotate-180 text-zinc-300" : ""
                                }`}
                              />
                            </span>
                          </button>
                          {isOpen && (
                            <div className="flex flex-wrap items-center justify-between gap-2 bg-black/65 px-4 py-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
                              <span>Check-in: {fmtPts(row.checkin_score)}</span>
                              <span>Social: {fmtPts(row.social_score)}</span>
                              <span>Referral: {fmtPts(row.refer_score)}</span>
                              <span>Site Rank: #{row.website_rank ?? "—"}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {!rankings.length && (
                      <p className="py-8 text-center text-xs text-zinc-500">No matching wallets.</p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION 2: TITAN X TESTNET ANALYTICS HEADER + TELEMETRY */}
            <section id="analysis-titanx" className="space-y-4 border-t border-zinc-800/70 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800/70 bg-[#070709]/95 px-4 py-3.5 sm:px-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800/70 bg-black p-1.5">
                    <img src="/titanx-logo.svg" alt="Titan X Testnet" className="h-full w-full object-contain" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-white">Titan X · Testnet Analytics</h2>
                      <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-900/90 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[9px] font-semibold uppercase text-zinc-400">
                        <Ban className="h-2.5 w-2.5" />
                        Unavailable
                      </span>
                    </div>
                    <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                      {titanXProj?.chain || "Canton Devnet"} · ${Number(txOverview?.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} volume · {txOverview?.total_points ?? 0} pts
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="hub-btn cursor-not-allowed text-xs opacity-45"
                >
                  <Ban size={13} />
                  Unavailable
                </button>
              </div>

              {txOverview?.enabled ? (
                <>
                  <div className="grid grid-cols-2 gap-[1px] overflow-hidden rounded-xl border border-zinc-800/70 bg-zinc-900/60 sm:grid-cols-5">
                    <div className="bg-[#070709] px-3 py-2.5">
                      <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TOTAL VOLUME</div>
                      <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">
                        ${txOverview.total_volume.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </div>
                    </div>
                    <div className="bg-[#070709] px-3 py-2.5">
                      <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TODAY VOLUME</div>
                      <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">
                        ${txOverview.daily_volume.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </div>
                    </div>
                    <div className="bg-[#070709] px-3 py-2.5">
                      <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TITANX POINTS</div>
                      <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">
                        {txOverview.total_points} pts
                      </div>
                    </div>
                    <div className="bg-[#070709] px-3 py-2.5">
                      <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">USDCX BALANCE</div>
                      <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">
                        {txOverview.total_balance_usdcx.toFixed(2)}
                      </div>
                    </div>
                    <div className="bg-[#070709] px-3 py-2.5">
                      <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TRADES / FEES</div>
                      <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">
                        {txOverview.total_trades} (${txOverview.total_fees_usdcx.toFixed(2)})
                      </div>
                    </div>
                  </div>

                  <div className="report-charts grid gap-4 lg:grid-cols-12">
                    <div className="rounded-2xl border border-zinc-800/70 bg-[#070709]/95 p-4 sm:p-5 lg:col-span-6">
                      <div className="mb-3 flex items-center justify-between">
                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                            14-Day Volume Activity
                          </h3>
                          <p className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                            Canton perp volume per UTC day
                          </p>
                        </div>
                      </div>
                      <div className="daily-bars flex h-36 items-end gap-1.5 pt-2 sm:h-44 sm:gap-2">
                        {txTrend.map((day, idx) => {
                          const barH = Math.round((day.volume / txPeakVol) * 100);
                          return (
                            <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                              <div className="flex h-28 w-full flex-col justify-end sm:h-32">
                                {day.volume > 0 ? (
                                  <div
                                    title={`${day.date}: $${day.volume.toLocaleString()} (${day.trades} orders)`}
                                    className="w-full rounded-t bg-indigo-400/90"
                                    style={{ height: `${Math.max(8, barH)}%` }}
                                  />
                                ) : (
                                  <div className="h-1 w-full rounded bg-zinc-900" />
                                )}
                              </div>
                              <span
                                className={`font-[family-name:var(--font-mono)] text-[9px] text-zinc-500 ${
                                  idx % 2 === 1 ? "hidden sm:inline" : ""
                                }`}
                              >
                                {day.date.slice(5)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Compact Realistic TitanX Leaderboard */}
                    <div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800/70 bg-[#070709]/95 lg:col-span-6">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 px-4 py-3">
                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                            Leaderboard
                          </h3>
                          <p className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                            {txRankings.length} wallets · Ranked by volume
                          </p>
                        </div>
                        <div className="relative w-40 sm:w-44">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
                          <input
                            aria-label="Filter Titan X leaderboard"
                            value={queryTx}
                            onChange={(e) => setQueryTx(e.target.value)}
                            placeholder="Search..."
                            className="h-7 w-full rounded-lg border border-zinc-800 bg-black pl-7 pr-2 font-[family-name:var(--font-mono)] text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-12 items-center border-b border-zinc-800/60 bg-black/50 px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                        <span className="col-span-1">#</span>
                        <span className="col-span-5">Profile</span>
                        <span className="col-span-2 text-right">USDCX</span>
                        <span className="col-span-2 text-right">Vol</span>
                        <span className="col-span-2 text-right">Pts</span>
                      </div>

                      <div className="sassy-scroll max-h-[250px] divide-y divide-zinc-800/50 overflow-y-auto">
                        {txRankings.map((row) => {
                          const badgeCls =
                            row.position === 1
                              ? "bg-amber-400/15 text-amber-300 border-amber-400/30"
                              : row.position === 2
                                ? "bg-zinc-300/15 text-zinc-200 border-zinc-400/30"
                                : row.position === 3
                                  ? "bg-orange-400/15 text-orange-300 border-orange-400/30"
                                  : "text-zinc-500 border-transparent";
                          return (
                            <div
                              key={row.id}
                              className="grid grid-cols-12 items-center px-3.5 py-2 text-xs tabular-nums transition hover:bg-white/[0.03]"
                            >
                              <span className="col-span-1">
                                <span
                                  className={`inline-flex h-5 w-5 items-center justify-center rounded border font-[family-name:var(--font-mono)] text-[10px] font-semibold ${badgeCls}`}
                                >
                                  {row.position}
                                </span>
                              </span>
                              <div className="col-span-5 min-w-0 pr-2">
                                <div className="truncate font-medium text-zinc-100">{row.profile_name}</div>
                                <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                                  {shortAddr(row.metamask_address)}
                                </div>
                              </div>
                              <span className="col-span-2 text-right font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                                {row.balance_usdcx.toFixed(0)}
                              </span>
                              <span className="col-span-2 text-right font-[family-name:var(--font-mono)] text-[11px] font-medium text-zinc-200">
                                ${Number(row.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                              </span>
                              <span className="col-span-2 text-right font-[family-name:var(--font-mono)] text-[11px] font-semibold text-indigo-200">
                                {row.points}
                              </span>
                            </div>
                          );
                        })}
                        {!txRankings.length && (
                          <p className="py-8 text-center text-xs text-zinc-500">No matching Titan X wallets.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-zinc-800/70 bg-[#070709]/80 px-4 py-8 text-center text-xs text-zinc-500">
                  Titan X Testnet is currently unavailable.
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
