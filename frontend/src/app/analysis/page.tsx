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
  Trophy,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  AnalysisOverview,
  fetchAnalysis,
  fetchMe,
  UserProfile,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

export default function AnalysisPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [data, setData] = useState<AnalysisOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  if (loading) {
    return <LoadingScreen title="SASSYPROJECT HUB" subtitle="COMPUTING ANALYTICS..." />;
  }

  const kpis = data?.kpis;
  const trend = data?.daily_trend || [];
  const maxDayCount = Math.max(1, ...trend.map((d) => d.success + d.failed));

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:py-8">
        <div className="mb-5 sm:mb-6">
          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            Analytics &amp; Scores
          </h1>
          <p className="text-xs text-zinc-400 sm:text-sm">
            14-day check-in reliability, gas telemetry, and per-profile score rankings.
          </p>
        </div>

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
                label="Portfolio Score"
                value={`${kpis.total_score} pts`}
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

            {/* 14-Day Activity Chart + Project Breakdown */}
            <div className="mb-6 grid gap-4 sm:mb-8 sm:gap-6 lg:grid-cols-12">
              <div className="rounded-2xl border border-zinc-800/60 bg-[#050505] p-4 sm:p-6 lg:col-span-7">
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

              <div className="rounded-2xl border border-zinc-800/60 bg-[#050505] p-4 sm:p-6 lg:col-span-5">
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
                        className="rounded-xl border border-zinc-800/60 bg-black p-3.5"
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
                          <span className="font-[family-name:var(--font-mono)] text-zinc-300">
                            {proj.total_score} pts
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

            {/* Leaderboard */}
            <section>
              <div className="mb-3 flex items-center gap-2">
                <Award className="h-4 w-4 text-white" />
                <h2 className="text-sm font-semibold text-white">
                  Profile Score &amp; Streak Leaderboard
                </h2>
              </div>

              {/* Mobile Leaderboard Cards */}
              <div className="space-y-2 md:hidden">
                {(data?.leaderboard || []).map((row, idx) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/60 bg-[#050505] px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-[family-name:var(--font-mono)] text-xs font-semibold text-zinc-500">
                        #{String(idx + 1).padStart(2, "0")}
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
                        <div className="truncate text-[11px] text-zinc-400">
                          {row.email || "No email"}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="font-[family-name:var(--font-mono)] text-xs font-semibold text-white">
                        {row.total_score} pts
                      </div>
                      <div className="mt-0.5 flex items-center justify-end gap-2 font-[family-name:var(--font-mono)] text-[10px]">
                        <span className="text-zinc-500">{row.max_streak}d</span>
                        <span
                          className={
                            row.checked_in_today ? "text-emerald-400" : "text-amber-300"
                          }
                        >
                          {row.checked_in_today ? "Done" : "Pending"}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Leaderboard Table */}
              <div className="hidden overflow-hidden rounded-2xl border border-zinc-800/60 bg-[#050505] md:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-800/60 bg-zinc-950 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
                      <tr>
                        <th className="px-4 py-3">Rank</th>
                        <th className="px-4 py-3">Profile</th>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Today</th>
                        <th className="px-4 py-3">Max Streak</th>
                        <th className="px-4 py-3 text-right">Total Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-900/80">
                      {(data?.leaderboard || []).map((row, idx) => (
                        <tr key={row.id} className="hover:bg-zinc-900/80]">
                          <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-400">
                            #{String(idx + 1).padStart(2, "0")}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-white">{row.profile_name}</span>
                            {row.chrome_dir && (
                              <span className="ml-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                                ({row.chrome_dir})
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-zinc-300">{row.email || "-"}</td>
                          <td className="px-4 py-3">
                            <span
                              className={
                                row.checked_in_today ? "text-emerald-400" : "text-amber-300"
                              }
                            >
                              {row.checked_in_today ? "Done" : "Pending"}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-200">
                            {row.max_streak}d
                          </td>
                          <td className="px-4 py-3 text-right font-[family-name:var(--font-mono)] font-semibold text-white">
                            {row.total_score} pts
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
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
    <div className={`rounded-2xl border border-zinc-800/60 bg-[#050505] p-3.5 sm:p-4 ${className}`}>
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
