"use client";

import "../mobile-reports.css";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { RunPanel } from "@/components/RunPanel";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProjectLogo } from "@/components/ProjectLogo";
import {
  AnalysisOverview,
  fetchAnalysis,
  fetchMe,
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
  const [user, setUser] = useState<UserProfile | null>(null);
  const [data, setData] = useState<AnalysisOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [selectedDate, setSelectedDate] = useState("");
  const [query, setQuery] = useState("");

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
  const rankings = (data?.leaderboard || []).filter(a => a.has_private_key && a.metamask_address)
    .map((a, i) => ({ ...a, position: i + 1 }))
    .filter(a => (a.profile_name + " " + a.metamask_address).toLowerCase().includes(query.trim().toLowerCase()));
  const txOverview = data?.titanx_overview;
  const txTrend = txOverview?.daily_trend || [];
  const txPeakVol = Math.max(1, ...txTrend.map(d => d.volume));
  const txRankings = (txOverview?.leaderboard || [])
    .map((a, i) => ({ ...a, position: i + 1 }))
    .filter(a => (a.profile_name + " " + a.metamask_address).toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="min-h-screen">
      <Navbar user={user} />
      <main className="hub-main report-phone analysis-phone">
        <header className="hub-head">
          <div>
            <h1 className="hub-title">Analysis</h1>
            {data && <p className="hub-muted mt-1">{data.kpis.total_profiles} wallets · {data.kpis.total_score.toLocaleString()} points · {data.kpis.success_rate}% success</p>}
          </div>
          <button onClick={handleSyncPoints} disabled={syncing || !data?.projects.some(p => p.slug === "4dlabs" && p.total_accounts)}
            className="hub-btn hub-primary">
            <RefreshCw className={syncing ? "animate-spin" : ""} size={15}/>{syncing ? "Syncing 4DLabs..." : "Verify & Sync"}
          </button>
        </header>
        {error && <p role="alert" className="text-rose-300">{error}</p>}
        <RunPanel lines={lines} progress={progress} busy={syncing} close={() => setLines([])} />
        {data && <>
          {/* 14-Day Activity Chart + Project Breakdown */}
          <div className="report-charts grid gap-4 sm:gap-6 lg:grid-cols-12">
            <div className="rounded-2xl bg-[#070709]/95 p-4 sm:p-6 lg:col-span-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">14-Day Buzz Activity</h2>
                  <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                    Daily confirmed vs failed check-ins (UTC)
                  </p>
                </div>
                <div className="flex items-center gap-3 font-[family-name:var(--font-mono)] text-[10px]">
                  <span className="inline-flex items-center gap-1 text-white">
                    <span className="h-2 w-2 rounded-sm bg-white" /> SUCCESS
                  </span>
                  <span className="inline-flex items-center gap-1 text-rose-400">
                    <span className="h-2 w-2 rounded-sm bg-rose-500" /> FAILED
                  </span>
                </div>
              </div>

              <div className="daily-bars flex h-44 items-end gap-1.5 pt-4 sm:h-48 sm:gap-2">
                {trend.map((day, idx) => {
                  const total = day.success + day.failed;
                  const successH = Math.round((day.success / peak) * 100);
                  const failedH = Math.round((day.failed / peak) * 100);
                  return (
                    <div key={day.date} className="relative flex flex-1 flex-col items-center gap-2">
                      <button type="button" className="absolute inset-0 z-10 sm:hidden"
                        aria-label={`${day.date}, ${day.success} successful, ${day.failed} failed`}
                        aria-pressed={selectedDay?.date === day.date}
                        onClick={() => setSelectedDate(day.date)} />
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
            {selectedDay && <div className="day-readout sm:hidden" aria-live="polite">
                <time dateTime={selectedDay.date}>{selectedDay.date.slice(5)}</time>
                <span>{selectedDay.success} successful</span>
                <span className="text-rose-300">{selectedDay.failed} failed</span>
              </div>}
            </div>

            <div className="rounded-2xl bg-[#070709]/95 p-4 sm:p-6 lg:col-span-5">
              <h2 className="mb-4 text-sm font-semibold text-white">Project Breakdown</h2>
              <div className="space-y-3">
                {(data?.projects || []).map((proj) => {
                  const isTx = proj.adapter === "titanx" || proj.slug === "titanx";
                  const pct =
                    proj.total_accounts > 0
                      ? Math.round((proj.checked_in_today / proj.total_accounts) * 100)
                      : 0;
                  return (
                    <Link href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                      key={proj.slug}
                      className="project-line block rounded-xl bg-black/80 p-3.5"
                    >
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-2 font-semibold text-white">
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                            <ProjectLogo slug={proj.slug} adapter={proj.adapter} name={proj.name} />
                          </span>
                          {proj.name}
                        </span>
                        <span className="font-[family-name:var(--font-mono)] text-zinc-200">
                          {isTx
                            ? `$${Number(proj.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} · ${fmtPts(proj.total_score)} pts`
                            : `${fmtPts(proj.total_score)} pts`}
                        </span>
                      </div>
                      <div className="mb-2 flex justify-between font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                        <span>{proj.chain}</span>
                        <span>
                          {proj.checked_in_today}/{proj.total_accounts} {isTx ? "TRADED" : "DONE"} ({pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-900">
                        <div
                          className="h-full rounded-full bg-white"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
          <section className="hub-card">
            <div className="hub-head p-5">
              <div><h2 className="font-semibold">4DLabs Leaderboard</h2><p className="hub-muted">Ranked by 4DLabs check-in &amp; site points</p></div>
              <input className="hub-field w-full sm:w-64" aria-label="Find a wallet" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a profile or address"/>
            </div>
            {rankings.map(row => <details key={row.id} className="hub-row">
              <summary className="flex cursor-pointer list-none items-center gap-3">
                <span className={`w-8 rounded-lg py-1 text-center ${row.position<=3 ? "bg-indigo-400/15 text-indigo-200" : "text-zinc-400"}`}>{row.position}</span>
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{row.profile_name}</div>
                  <div className="hub-muted font-mono">{shortAddr(row.metamask_address)}</div></div>
                <span className="hidden w-24 text-zinc-400 sm:inline">{row.max_streak}d streak</span>
                <span className="hidden w-28 text-zinc-400 md:inline">{row.checked_in_today ? "Checked in" : "Pending"}</span>
                <strong className="w-24 text-right">{fmtPts(row.total_score)} pts</strong><span aria-hidden>⌄</span>
              </summary>
              <div className="hub-muted mt-3 grid grid-cols-2 gap-2 rounded-lg bg-zinc-900 p-3 sm:grid-cols-4">
                <span>Check-in · {fmtPts(row.checkin_score)}</span><span>Social · {fmtPts(row.social_score)}</span>
                <span>Referral · {fmtPts(row.refer_score)}</span><span>Site rank · {row.website_rank ?? "—"}</span>
                <span className="col-span-full break-all">{row.metamask_address}</span>
                <span className="col-span-full">{row.max_streak}d streak · {row.checked_in_today ? "Checked in" : "Pending"} · {row.last_verified_at ? "Verified " + new Date(row.last_verified_at).toLocaleString() : "No verification yet"}</span>
              </div>
            </details>)}
            {!rankings.length && <p className="hub-empty">No matching wallets.</p>}
          </section>

          {txOverview?.enabled && (
            <section className="space-y-4">
              <div className="rounded-2xl bg-[#070709]/95 p-4 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <img src="/titanx-logo.svg" alt="Titan X Testnet" className="h-5 w-5 object-contain" />
                    <div>
                      <h2 className="text-sm font-semibold text-white">Titan X Testnet Overview</h2>
                      <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                        Isolated Canton perp volume, points &amp; 14-day trade activity
                      </p>
                    </div>
                  </div>
                  <Link href="/project?slug=titanx" className="hub-btn">Open TitanX Workspace →</Link>
                </div>

                <div className="mb-5 grid grid-cols-2 gap-[1px] overflow-hidden rounded-xl border border-zinc-800/60 bg-zinc-900/60 sm:grid-cols-5">
                  <div className="bg-black/90 px-3 py-2.5">
                    <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TOTAL VOLUME</div>
                    <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">${txOverview.total_volume.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="bg-black/90 px-3 py-2.5">
                    <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TODAY VOLUME</div>
                    <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">${txOverview.daily_volume.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                  </div>
                  <div className="bg-black/90 px-3 py-2.5">
                    <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TITANX POINTS</div>
                    <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">{txOverview.total_points} pts</div>
                  </div>
                  <div className="bg-black/90 px-3 py-2.5">
                    <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">USDCX BALANCE</div>
                    <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">{txOverview.total_balance_usdcx.toFixed(2)}</div>
                  </div>
                  <div className="bg-black/90 px-3 py-2.5">
                    <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">TRADES / FEES</div>
                    <div className="mt-0.5 font-[family-name:var(--font-mono)] text-sm font-bold text-white">{txOverview.total_trades} (${txOverview.total_fees_usdcx.toFixed(2)})</div>
                  </div>
                </div>

                <div className="daily-bars flex h-32 items-end gap-1.5 pt-2 sm:gap-2">
                  {txTrend.map((day, idx) => {
                    const barH = Math.round((day.volume / txPeakVol) * 100);
                    return (
                      <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                        <div className="flex h-24 w-full flex-col justify-end">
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
                        <span className={`font-[family-name:var(--font-mono)] text-[9px] text-zinc-500 ${idx % 2 === 1 ? "hidden sm:inline" : ""}`}>
                          {day.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <section className="hub-card">
                <div className="hub-head p-5">
                  <div>
                    <h2 className="font-semibold">Titan X Volume &amp; Points Leaderboard</h2>
                    <p className="hub-muted">Ranked by Titan X Testnet trading volume</p>
                  </div>
                </div>
                {txRankings.map((row) => (
                  <div key={row.id} className="hub-row flex items-center gap-3">
                    <span className={`w-8 rounded-lg py-1 text-center ${row.position <= 3 ? "bg-indigo-400/15 text-indigo-200" : "text-zinc-400"}`}>{row.position}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{row.profile_name}</div>
                      <div className="hub-muted font-mono">{shortAddr(row.metamask_address)}{row.code_used ? ` · ref:${row.code_used}` : ""}</div>
                    </div>
                    <span className="hidden w-28 text-right font-[family-name:var(--font-mono)] text-xs text-zinc-300 sm:inline">{row.balance_usdcx.toFixed(2)} USDCX</span>
                    <span className="hidden w-28 text-right font-[family-name:var(--font-mono)] text-xs text-zinc-300 md:inline">${row.daily_volume.toLocaleString()} today</span>
                    <strong className="w-28 text-right font-[family-name:var(--font-mono)] text-xs">${row.total_volume.toLocaleString()}</strong>
                    <span className="w-20 text-right font-[family-name:var(--font-mono)] text-xs text-indigo-200">{row.points} pts</span>
                  </div>
                ))}
                {!txRankings.length && <p className="hub-empty">No matching Titan X wallets.</p>}
              </section>
            </section>
          )}
        </>}
      </main>
    </div>
  );
}
