"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  Activity,
  Award,
  Flame,
  Fuel,
  KeyRound,
  RefreshCw,
  Trophy,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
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
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

export default function AnalysisPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [data, setData] = useState<AnalysisOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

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
    setSyncStatus("Connecting to dapp.4dlabs.space...");
    try {
      await streamVerifyProject("4dlabs", {}, (ev) => {
        if (ev.type === "progress") {
          setSyncStatus(`Syncing ${ev.profile_name} (${ev.index}/${ev.total})...`);
        } else if (ev.type === "done") {
          setSyncStatus(
            `Synced ${ev.total || 0} wallets -> Done Today: ${ev.done_today || 0} | Pending: ${ev.pending_today || 0}`
          );
        } else if (ev.type === "error") {
          setSyncStatus(`Error: ${ev.detail}`);
        }
      });
      await load();
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  if (loading) {
    return <LoadingScreen />;
  }

  const kpis = data?.kpis;
  const trend = data?.daily_trend || [];
  const maxDayCount = Math.max(1, ...trend.map((d) => d.success + d.failed));
  const leaderboard = data?.leaderboard || [];

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:py-8">
        <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Analytics &amp; Leaderboard
            </h1>
            <p className="text-xs text-zinc-400 sm:text-sm">
              Real 4DLabs wallet points, global rank breakdown, and 14-day reliability.
            </p>
          </div>

          <button
            onClick={handleSyncPoints}
            disabled={syncing}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50 sm:w-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing 4DLabs..." : "Verify & Sync Real Points"}
          </button>
        </div>

        {syncStatus && (
          <div className="mb-5 flex items-center justify-between rounded-xl bg-[#070709]/95 px-4 py-2.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-200">
            <span className="pointer-events-none select-none">{syncStatus}</span>
            {!syncing && (
              <button
                onClick={() => setSyncStatus(null)}
                className="text-[10px] text-zinc-500 hover:text-white"
              >
                CLEAR
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {kpis && (
          <>
            {/* KPI Grid */}
            <div className="mb-6 grid grid-cols-2 gap-3 sm:mb-8 sm:gap-4 lg:grid-cols-5">
              <KpiCard
                label="Total Real Points"
                value={`${fmtPts(kpis.total_score)} pts`}
                sub={`${kpis.total_projects} active project(s)`}
                icon={<Trophy className="h-4 w-4 text-emerald-400" />}
              />
              <KpiCard
                label="Success Rate"
                value={`${kpis.success_rate}%`}
                sub={`${kpis.total_checkins} ok · ${kpis.total_failed} failed`}
                icon={<Activity className="h-4 w-4 text-white" />}
              />
              <KpiCard
                label="Gas Spent"
                value={`${kpis.total_fee_bnb}`}
                sub="BNB on BSC Mainnet"
                icon={<Fuel className="h-4 w-4 text-zinc-300" />}
              />
              <KpiCard
                label="Vault Coverage"
                value={`${kpis.keys_configured}/${kpis.total_profiles}`}
                sub="Encrypted keys stored"
                icon={<KeyRound className="h-4 w-4 text-emerald-400" />}
              />
              <KpiCard
                label="Pending Today"
                value={String(kpis.pending_today)}
                sub="Accounts needing Buzz"
                icon={<Flame className="h-4 w-4 text-amber-300" />}
                className="col-span-2 lg:col-span-1"
              />
            </div>

            {/* Clear Portfolio Leaderboard First for Fast Overview */}
            <section className="mb-6 sm:mb-8">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-white">
                    Wallet Points Leaderboard
                  </h2>
                </div>
                <span className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                  Sorted by real verified total points ({leaderboard.length} wallets)
                </span>
              </div>

              {/* Mobile Leaderboard Cards */}
              <div className="space-y-2.5 md:hidden">
                {leaderboard.map((row, idx) => {
                  const bonusPts =
                    row.social_score !== null && row.social_score !== undefined
                      ? (row.social_score || 0) + (row.refer_score || 0)
                      : null;
                  return (
                    <div
                      key={row.id}
                      className="rounded-2xl bg-[#070709]/95 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-[family-name:var(--font-mono)] text-xs font-bold ${
                              idx === 0
                                ? "bg-amber-400/20 text-amber-300"
                                : idx === 1
                                ? "bg-zinc-300/15 text-zinc-200"
                                : idx === 2
                                ? "bg-orange-400/15 text-orange-300"
                                : "bg-zinc-900 text-zinc-400"
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-white">
                              {row.profile_name}
                              {row.chrome_dir && (
                                <span className="ml-1.5 font-[family-name:var(--font-mono)] text-[10px] font-normal text-zinc-500">
                                  {row.chrome_dir}
                                </span>
                              )}
                            </div>
                            <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                              {shortAddr(row.metamask_address)} · {row.email || "No email"}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          <div className="font-[family-name:var(--font-mono)] text-base font-bold text-white">
                            {fmtPts(row.total_score)}{" "}
                            <span className="text-[10px] font-normal text-zinc-400">pts</span>
                          </div>
                          <div className="font-[family-name:var(--font-mono)] text-[10px]">
                            <span
                              className={
                                row.checked_in_today ? "text-emerald-400" : "text-amber-300"
                              }
                            >
                              {row.checked_in_today ? "Done" : "Pending"}
                            </span>
                            <span className="ml-1.5 text-zinc-500">{row.max_streak}d</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-900 pt-2.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
                        <span>Check-In: {fmtPts(row.checkin_score)}</span>
                        <span>·</span>
                        <span>Social/Ref: {fmtPts(bonusPts)}</span>
                        <span>·</span>
                        <span>
                          4D Rank: {row.website_rank && row.website_rank > 0 ? `#${row.website_rank}` : "—"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Leaderboard Table */}
              <div className="hidden overflow-hidden rounded-2xl bg-[#070709]/95 md:block">
                <div className="sassy-scroll max-h-[480px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-zinc-900 bg-[#0b0b0e] font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
                      <tr>
                        <th className="px-4 py-3">Rank</th>
                        <th className="px-4 py-3">Profile &amp; Wallet</th>
                        <th className="px-4 py-3">Today</th>
                        <th className="px-4 py-3">Streak</th>
                        <th className="px-4 py-3">Check-In Pts</th>
                        <th className="px-4 py-3">Social &amp; Refer</th>
                        <th className="px-4 py-3">4D Global Rank</th>
                        <th className="px-4 py-3 text-right">Real Total Points</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/70">
                      {leaderboard.map((row, idx) => {
                        const bonusPts =
                          row.social_score !== null && row.social_score !== undefined
                            ? (row.social_score || 0) + (row.refer_score || 0)
                            : null;
                        return (
                          <tr key={row.id} className="transition hover:bg-zinc-900/40">
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex h-6 min-w-[28px] items-center justify-center rounded-md px-1.5 font-[family-name:var(--font-mono)] text-[11px] font-bold ${
                                  idx === 0
                                    ? "bg-amber-400/20 text-amber-300"
                                    : idx === 1
                                    ? "bg-zinc-300/15 text-zinc-200"
                                    : idx === 2
                                    ? "bg-orange-400/15 text-orange-300"
                                    : "text-zinc-400"
                                }`}
                              >
                                #{String(idx + 1).padStart(2, "0")}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-white">
                                {row.profile_name}
                                {row.chrome_dir && (
                                  <span className="ml-2 font-[family-name:var(--font-mono)] text-[10px] font-normal text-zinc-500">
                                    {row.chrome_dir}
                                  </span>
                                )}
                              </div>
                              <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                                {shortAddr(row.metamask_address)} · {row.email || "—"}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`rounded-full px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold ${
                                  row.checked_in_today
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-amber-500/15 text-amber-300"
                                }`}
                              >
                                {row.checked_in_today ? "DONE" : "PENDING"}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-200">
                              {row.max_streak}d
                            </td>
                            <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-300">
                              {fmtPts(row.checkin_score)}
                            </td>
                            <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-300">
                              {fmtPts(bonusPts)}
                            </td>
                            <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-400">
                              {row.website_rank && row.website_rank > 0
                                ? `#${row.website_rank.toLocaleString()}`
                                : "—"}
                            </td>
                            <td className="px-4 py-3 text-right font-[family-name:var(--font-mono)] text-sm font-bold text-white">
                              {fmtPts(row.total_score)}{" "}
                              <span className="text-[10px] font-normal text-zinc-400">pts</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* 14-Day Activity Chart + Project Breakdown */}
            <div className="grid gap-4 sm:gap-6 lg:grid-cols-12">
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

                <div className="flex h-44 items-end gap-1.5 pt-4 sm:h-48 sm:gap-2">
                  {trend.map((day, idx) => {
                    const total = day.success + day.failed;
                    const successH = Math.round((day.success / maxDayCount) * 100);
                    const failedH = Math.round((day.failed / maxDayCount) * 100);
                    return (
                      <div key={day.date} className="flex flex-1 flex-col items-center gap-2">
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
              </div>

              <div className="rounded-2xl bg-[#070709]/95 p-4 sm:p-6 lg:col-span-5">
                <h2 className="mb-4 text-sm font-semibold text-white">Project Breakdown</h2>
                <div className="space-y-3">
                  {(data?.projects || []).map((proj) => {
                    const pct =
                      proj.total_accounts > 0
                        ? Math.round((proj.checked_in_today / proj.total_accounts) * 100)
                        : 0;
                    return (
                      <div
                        key={proj.slug}
                        className="rounded-xl bg-black/80 p-3.5"
                      >
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="inline-flex items-center gap-2 font-semibold text-white">
                            {proj.slug === "4dlabs" && (
                              <img
                                src="/4dlabs-logo.png"
                                alt={proj.name}
                                className="h-4 w-4 object-contain"
                              />
                            )}
                            {proj.name}
                          </span>
                          <span className="font-[family-name:var(--font-mono)] text-zinc-200">
                            {fmtPts(proj.total_score)} pts
                          </span>
                        </div>
                        <div className="mb-2 flex justify-between font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                          <span>{proj.chain}</span>
                          <span>
                            {proj.checked_in_today}/{proj.total_accounts} DONE ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-900">
                          <div
                            className="h-full rounded-full bg-white"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
  className = "",
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl bg-[#070709]/95 p-3.5 sm:p-4 ${className}`}>
      <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 font-[family-name:var(--font-mono)] text-xl font-bold text-white sm:mt-2 sm:text-2xl">
        {value}
      </div>
      <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>
    </div>
  );
}
