"use client";

import "../mobile-reports.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  Coins,
  Cpu,
  Fuel,
  Gauge,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
  Wallet,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProjectLogo } from "@/components/ProjectLogo";
import { RunPanel } from "@/components/RunPanel";
import { TrophyCup } from "@/components/TrophyIcon";
import {
  AnalysisOverview,
  fetchAnalysis,
  fetchKinLeaderboard,
  fetchKinStatus,
  fetchMe,
  getCachedData,
  getCachedMe,
  KinLeaderboardResponse,
  KinStatusResponse,
  ProjectSummary,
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

type KinBoardEntry = {
  key: string;
  position: number;
  name: string;
  subtitle: string;
  score: string;
};

function extractKinEntries(raw: unknown): KinBoardEntry[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const k of ["leaderboard", "entries", "items", "data", "ranks", "users"]) {
      if (Array.isArray(obj[k])) {
        list = obj[k] as unknown[];
        break;
      }
    }
  }
  return list.slice(0, 50).map((item, idx) => {
    const rec = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const rankRaw = rec.rank ?? rec.position;
    const pos = typeof rankRaw === "number" && Number.isFinite(rankRaw) ? rankRaw : idx + 1;
    const name = String(
      rec.name ?? rec.username ?? rec.displayName ?? rec.email ?? rec.user ?? `Account #${pos}`
    );
    const addr = rec.address ?? rec.wallet ?? rec.id ?? "";
    const pts = rec.points ?? rec.score ?? rec.balance ?? rec.totalPoints ?? rec.total_points ?? "—";
    return {
      key: `${pos}-${name}-${idx}`,
      position: pos,
      name,
      subtitle: typeof addr === "string" && addr ? shortAddr(addr) : "Kin Identity",
      score: typeof pts === "number" ? pts.toLocaleString(undefined, { maximumFractionDigits: 2 }) : String(pts),
    };
  });
}

function RankBadge({ position }: { position: number }) {
  if (position === 1 || position === 2 || position === 3) {
    return (
      <span className="inline-flex h-6 w-6 items-center justify-center">
        <TrophyCup tier={position} size="sm" />
      </span>
    );
  }
  return (
    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-zinc-900 font-[family-name:var(--font-mono)] text-[11px] font-medium text-zinc-400">
      {position}
    </span>
  );
}

function StatCard({
  icon,
  iconTone,
  label,
  value,
}: {
  icon: React.ReactNode;
  iconTone: string;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-400">{label}</span>
        <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconTone}`}>
          {icon}
        </span>
      </div>
      <div className="truncate text-xl font-semibold tracking-tight text-white tabular-nums sm:text-2xl">
        {value}
      </div>
    </div>
  );
}

function PodiumCards({
  items,
}: {
  items: {
    id: string;
    position: 1 | 2 | 3;
    title: string;
    subtitle: string;
    metric: string;
    meta?: string;
  }[];
}) {
  if (!items.length) return null;

  const first = items.find((i) => i.position === 1);
  const second = items.find((i) => i.position === 2);
  const third = items.find((i) => i.position === 3);

  const ordered = [
    second ? { ...second, orderCls: "order-2 sm:order-1", heightCls: "sm:py-5" } : null,
    first ? { ...first, orderCls: "order-1 sm:order-2", heightCls: "sm:py-7" } : null,
    third ? { ...third, orderCls: "order-3 sm:order-3", heightCls: "sm:py-5" } : null,
  ].filter(Boolean) as {
    id: string;
    position: 1 | 2 | 3;
    title: string;
    subtitle: string;
    metric: string;
    meta?: string;
    orderCls: string;
    heightCls: string;
  }[];

  const tierStyle: Record<1 | 2 | 3, { border: string; label: string; labelCls: string; bg: string }> = {
    1: {
      border: "border-[#E8B93A]/40",
      label: "1st · Gold",
      labelCls: "bg-[#E8B93A]/15 text-[#F7DC84]",
      bg: "bg-gradient-to-b from-[#E8B93A]/[0.09] via-zinc-950/95 to-zinc-950/95",
    },
    2: {
      border: "border-slate-300/35",
      label: "2nd · Silver",
      labelCls: "bg-slate-300/15 text-slate-200",
      bg: "bg-gradient-to-b from-slate-300/[0.08] via-zinc-950/95 to-zinc-950/95",
    },
    3: {
      border: "border-[#CD7F32]/40",
      label: "3rd · Bronze",
      labelCls: "bg-[#CD7F32]/15 text-[#E8A972]",
      bg: "bg-gradient-to-b from-[#CD7F32]/[0.09] via-zinc-950/95 to-zinc-950/95",
    },
  };

  return (
    <div className="grid gap-4 sm:grid-cols-3 sm:items-end">
      {ordered.map((entry) => {
        const s = tierStyle[entry.position];
        return (
          <div
            key={entry.id}
            className={`flex flex-col items-center rounded-2xl border px-5 py-5 text-center backdrop-blur-sm ${s.border} ${s.bg} ${entry.orderCls} ${entry.heightCls}`}
          >
            <TrophyCup tier={entry.position} size="lg" />
            <span className={`mt-3 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${s.labelCls}`}>
              {s.label}
            </span>
            <div className="mt-2.5 max-w-full truncate text-base font-semibold text-white">
              {entry.title}
            </div>
            <div className="mt-0.5 max-w-full truncate font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
              {entry.subtitle}
            </div>
            <div className="mt-3 text-xl font-semibold tracking-tight text-white tabular-nums">
              {entry.metric}
            </div>
            {entry.meta && <div className="mt-1 text-xs text-zinc-400">{entry.meta}</div>}
          </div>
        );
      })}
    </div>
  );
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
  const [activeSlug, setActiveSlug] = useState<string>("4dlabs");

  // 4DLabs state
  const [syncing, setSyncing] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [selectedDate, setSelectedDate] = useState("");
  const [query4d, setQuery4d] = useState("");
  const [expanded4d, setExpanded4d] = useState<string | null>(null);

  // TitanX state
  const [queryTx, setQueryTx] = useState("");

  // Kin ID live state
  const [kinStatus, setKinStatus] = useState<KinStatusResponse | null>(null);
  const [kinBoard, setKinBoard] = useState<KinLeaderboardResponse | null>(null);
  const [kinLoading, setKinLoading] = useState(false);
  const [kinError, setKinError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [me, overview] = await Promise.all([fetchMe(), fetchAnalysis()]);
    setUser(me);
    setData(overview);
  }, []);

  const loadKin = useCallback(async (force = false) => {
    setKinLoading(true);
    setKinError(null);
    try {
      const st = await fetchKinStatus(force);
      setKinStatus(st);
      if (st.linked) {
        try {
          const lb = await fetchKinLeaderboard();
          setKinBoard(lb);
        } catch {
          setKinBoard(null);
        }
      } else {
        setKinBoard(null);
      }
    } catch (err) {
      setKinError(err instanceof Error ? err.message : "Could not load Kin ID analytics.");
    } finally {
      setKinLoading(false);
    }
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

  useEffect(() => {
    if (!data?.projects?.length) return;
    if (!data.projects.some((p) => p.slug === activeSlug)) {
      const prefer = data.projects.find((p) => p.adapter === "4dlabs") || data.projects[0];
      if (prefer) setActiveSlug(prefer.slug);
    }
  }, [activeSlug, data]);

  useEffect(() => {
    if (activeSlug === "kin-id" && !kinStatus && !kinLoading && !kinError && user) {
      loadKin(false);
    }
  }, [activeSlug, kinError, kinLoading, kinStatus, loadKin, user]);

  async function handleSyncPoints() {
    setSyncing(true);
    setError(null);
    setLines(["Connecting to 4DLabs..."]);
    setProgress({ current: 0, total: 0 });
    const print = (value: string) => setLines((prev) => [...prev, value]);
    let ended = false;
    try {
      await streamVerifyProject("4dlabs", {}, (ev) => {
        if (ev.type === "start") {
          setProgress({ current: 0, total: ev.total || 0 });
          print(`Checking ${ev.total} wallets`);
        } else if (ev.type === "progress") {
          print(`[${ev.index}/${ev.total}] ${ev.profile_name}`);
        } else if (ev.type === "result") {
          setProgress((prev) => ({ ...prev, current: prev.current + 1 }));
          const status =
            ev.status === "VerifiedDone"
              ? "Checked in"
              : ev.status === "VerifiedPending"
                ? "Pending"
                : ev.status === "Skipped"
                  ? "Skipped"
                  : "Verification failed";
          print(
            `${ev.profile_name} · ${status}${ev.website_score != null ? " · " + ev.website_score + " pts" : ""}`
          );
        } else if (ev.type === "done") {
          ended = true;
          print(
            `Finished · ${ev.done_today ?? 0} checked in · ${ev.pending_today ?? 0} pending · ${ev.unready ?? 0} unavailable`
          );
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

  const tabs: ProjectSummary[] = useMemo(() => {
    if (!data?.projects?.length) return [];
    const order = (p: ProjectSummary) =>
      p.adapter === "4dlabs" || p.slug === "4dlabs"
        ? 0
        : p.adapter === "kin" || p.slug === "kin-id"
          ? 1
          : p.adapter === "titanx" || p.slug === "titanx"
            ? 2
            : 3;
    return [...data.projects].sort((a, b) => order(a) - order(b));
  }, [data]);

  const kinEntries = useMemo(
    () => extractKinEntries(kinBoard?.leaderboard),
    [kinBoard]
  );

  if (loading) return <LoadingScreen />;

  const trend = data?.daily_trend || [];
  const selectedDay = trend.find((d) => d.date === selectedDate) ?? trend[trend.length - 1];
  const peak = Math.max(1, ...trend.map((d) => d.success + d.failed));
  const activeProj = tabs.find((p) => p.slug === activeSlug) || tabs[0];
  const isActive4d = activeProj?.adapter === "4dlabs" || activeProj?.slug === "4dlabs";
  const isActiveKin = activeProj?.adapter === "kin" || activeProj?.slug === "kin-id";
  const isActiveTitan = activeProj?.adapter === "titanx" || activeProj?.slug === "titanx";

  const ranked4dAll = (data?.leaderboard || [])
    .filter((a) => a.has_private_key && a.metamask_address)
    .map((a, i) => ({ ...a, position: i + 1 }));
  const rankings4d = ranked4dAll.filter((a) =>
    (a.profile_name + " " + (a.metamask_address || ""))
      .toLowerCase()
      .includes(query4d.trim().toLowerCase())
  );

  const txOverview = data?.titanx_overview;
  const txTrend = txOverview?.daily_trend || [];
  const txPeakVol = Math.max(1, ...txTrend.map((d) => d.volume));
  const txRankAll = (txOverview?.leaderboard || []).map((a, i) => ({ ...a, position: i + 1 }));
  const txRankings = txRankAll.filter((a) =>
    (a.profile_name + " " + (a.metamask_address || ""))
      .toLowerCase()
      .includes(queryTx.trim().toLowerCase())
  );

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="report-phone analysis-phone mx-auto max-w-5xl px-4 pb-28 pt-8 sm:px-8 sm:pt-12">
        {/* Clean Header matching /more */}
        <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-white">Analysis</h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              Dedicated analytics, trends, and ranked leaderboards per project.
            </p>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-5 py-3.5 text-sm text-rose-300"
          >
            {error}
          </div>
        )}

        {/* Separate Project Tab Switcher with Crisp B&W Original Logos */}
        {tabs.length > 0 && (
          <div
            role="tablist"
            aria-label="Project analytics tabs"
            className="mb-6 inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-1.5 backdrop-blur-sm"
          >
            {tabs.map((proj) => {
              const selected = proj.slug === activeProj?.slug;
              const isTitan = proj.adapter === "titanx" || proj.slug === "titanx";
              return (
                <button
                  key={proj.slug}
                  role="tab"
                  type="button"
                  aria-selected={selected}
                  onClick={() => setActiveSlug(proj.slug)}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition focus-visible:ring-2 focus-visible:ring-white ${
                    selected
                      ? "bg-white text-black shadow-sm"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-white"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md p-0.5 ${
                      selected ? "bg-black/5" : "bg-zinc-900"
                    }`}
                  >
                    <ProjectLogo
                      slug={proj.slug}
                      adapter={proj.adapter}
                      name={proj.name}
                      className={`h-full w-full object-contain ${selected ? "invert" : ""}`}
                    />
                  </span>
                  <span>{proj.name}</span>
                  {isTitan && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        selected ? "bg-black/10 text-zinc-700" : "bg-zinc-900 text-zinc-500"
                      }`}
                    >
                      Off
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* TAB CONTENT: 4DLABS */}
        {data && activeProj && isActive4d && (
          <section role="tabpanel" aria-label="4DLabs analytics" className="space-y-6">
            {/* Project Action Header Card */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm sm:p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900 p-2.5">
                  <ProjectLogo slug={activeProj.slug} adapter={activeProj.adapter} name={activeProj.name} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-white">{activeProj.name}</h2>
                    <span className="rounded-full bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                      Live
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-zinc-400">
                    {activeProj.chain} · {activeProj.checked_in_today} / {activeProj.total_accounts} checked in today
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <Link
                  href={`/project?slug=${encodeURIComponent(activeProj.slug)}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-4 py-2.5 text-sm font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-800"
                >
                  Workspace <ArrowUpRight size={15} className="text-zinc-400" />
                </Link>
                <button
                  onClick={handleSyncPoints}
                  disabled={syncing || !activeProj.total_accounts}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RefreshCw className={syncing ? "animate-spin" : ""} size={15} />
                  {syncing ? "Syncing..." : "Verify & Sync"}
                </button>
              </div>
            </div>

            <RunPanel lines={lines} progress={progress} busy={syncing} close={() => setLines([])} />

            {/* 4 Spacious Stat Cards */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard
                icon={<CheckCircle2 size={18} />}
                iconTone="bg-emerald-400/10 text-emerald-300"
                label="Checked In Today"
                value={`${activeProj.checked_in_today} / ${activeProj.total_accounts}`}
              />
              <StatCard
                icon={<Sparkles size={18} />}
                iconTone="bg-indigo-400/10 text-indigo-300"
                label="Total Score"
                value={`${data.kpis.total_score.toLocaleString()} pts`}
              />
              <StatCard
                icon={<Gauge size={18} />}
                iconTone="bg-cyan-400/10 text-cyan-300"
                label="Success Rate"
                value={`${data.kpis.success_rate}%`}
              />
              <StatCard
                icon={<Fuel size={18} />}
                iconTone="bg-violet-400/10 text-violet-300"
                label="Gas Spent"
                value={`${data.kpis.total_fee_bnb} BNB`}
              />
            </div>

            {/* Real Gold, Silver & Bronze Trophy Podium */}
            <PodiumCards
              items={ranked4dAll.slice(0, 3).map((r) => ({
                id: r.id,
                position: r.position as 1 | 2 | 3,
                title: r.profile_name,
                subtitle: shortAddr(r.metamask_address),
                metric: `${fmtPts(r.total_score)} pts`,
                meta: `${r.max_streak}d streak · ${r.checked_in_today ? "Checked in" : "Pending"}`,
              }))}
            />

            {/* Activity Chart + Full Trophy Leaderboard */}
            <div className="report-charts grid gap-4 lg:grid-cols-12">
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm sm:p-6 lg:col-span-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-white">14-Day Activity</h3>
                    <p className="text-xs text-zinc-400">Confirmed vs failed check-ins (UTC)</p>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-zinc-200">
                      <span className="h-2 w-2 rounded-sm bg-white" /> OK
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-rose-300">
                      <span className="h-2 w-2 rounded-sm bg-rose-500" /> Fail
                    </span>
                  </div>
                </div>

                <div className="daily-bars flex h-44 items-end gap-1.5 pt-2 sm:h-52 sm:gap-2">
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
                        <div className="flex h-36 w-full flex-col justify-end gap-0.5 sm:h-40">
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

              {/* Ranked Leaderboard Card */}
              <div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/90 backdrop-blur-sm lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-4">
                  <div>
                    <h3 className="text-base font-semibold text-white">Leaderboard</h3>
                    <p className="text-xs text-zinc-400">
                      {rankings4d.length} wallets · Click a row for score breakdown
                    </p>
                  </div>
                  <div className="relative w-full sm:w-48">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <input
                      aria-label="Filter 4DLabs leaderboard"
                      value={query4d}
                      onChange={(e) => setQuery4d(e.target.value)}
                      placeholder="Search wallet..."
                      className="h-9 w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 items-center border-b border-zinc-800/60 bg-black/40 px-5 py-2.5 text-[11px] font-medium text-zinc-500">
                  <span className="col-span-2 sm:col-span-1">Rank</span>
                  <span className="col-span-5">Profile</span>
                  <span className="hidden text-right sm:col-span-2 sm:block">Streak</span>
                  <span className="col-span-2 text-center">Today</span>
                  <span className="col-span-3 text-right sm:col-span-2">Points</span>
                </div>

                <div className="sassy-scroll max-h-[300px] divide-y divide-zinc-800/50 overflow-y-auto">
                  {rankings4d.map((row) => {
                    const isOpen = expanded4d === row.id;
                    return (
                      <div key={row.id}>
                        <button
                          type="button"
                          onClick={() => setExpanded4d(isOpen ? null : row.id)}
                          className="grid w-full grid-cols-12 items-center px-5 py-3 text-left text-xs tabular-nums transition hover:bg-zinc-900/55"
                        >
                          <span className="col-span-2 flex items-center sm:col-span-1">
                            <RankBadge position={row.position} />
                          </span>
                          <div className="col-span-5 min-w-0 pr-2">
                            <div className="truncate text-sm font-medium text-zinc-100">
                              {row.profile_name}
                            </div>
                            <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                              {shortAddr(row.metamask_address)}
                            </div>
                          </div>
                          <span className="hidden text-right text-xs text-zinc-400 sm:col-span-2 sm:block">
                            {row.max_streak}d
                          </span>
                          <span className="col-span-2 text-center">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                row.checked_in_today
                                  ? "bg-emerald-400/10 text-emerald-300"
                                  : "bg-zinc-900 text-zinc-500"
                              }`}
                            >
                              {row.checked_in_today ? "Done" : "Wait"}
                            </span>
                          </span>
                          <span className="col-span-3 inline-flex items-center justify-end gap-1 text-sm font-semibold text-white sm:col-span-2">
                            {fmtPts(row.total_score)}
                            <ChevronDown
                              className={`h-3.5 w-3.5 text-zinc-600 transition-transform ${
                                isOpen ? "rotate-180 text-white" : ""
                              }`}
                            />
                          </span>
                        </button>
                        {isOpen && (
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-black/50 px-5 py-2.5 text-xs text-zinc-400">
                            <span>Check-in: <strong className="text-zinc-200">{fmtPts(row.checkin_score)}</strong></span>
                            <span>Social: <strong className="text-zinc-200">{fmtPts(row.social_score)}</strong></span>
                            <span>Referral: <strong className="text-zinc-200">{fmtPts(row.refer_score)}</strong></span>
                            <span>Site Rank: <strong className="text-zinc-200">#{row.website_rank ?? "—"}</strong></span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {!rankings4d.length && (
                    <p className="py-10 text-center text-sm text-zinc-500">No matching wallets.</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB CONTENT: KIN ID */}
        {data && activeProj && isActiveKin && (
          <section role="tabpanel" aria-label="Kin ID analytics" className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm sm:p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900 p-2.5">
                  <ProjectLogo slug={activeProj.slug} adapter={activeProj.adapter} name={activeProj.name} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-white">{activeProj.name}</h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        !(kinStatus?.linked ?? activeProj.kin_linked)
                          ? "bg-zinc-800 text-zinc-300"
                          : (kinStatus?.isMining ?? activeProj.kin_is_mining)
                            ? "bg-emerald-400/10 text-emerald-300"
                            : "bg-sky-400/10 text-sky-300"
                      }`}
                    >
                      {!(kinStatus?.linked ?? activeProj.kin_linked)
                        ? "Setup needed"
                        : (kinStatus?.isMining ?? activeProj.kin_is_mining)
                          ? "Mining"
                          : "Idle"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-zinc-400">
                    {activeProj.chain} · 6-hour auto-mint cycle
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <Link
                  href="/project?slug=kin-id"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-4 py-2.5 text-sm font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-800"
                >
                  Open Workspace <ArrowUpRight size={15} className="text-zinc-400" />
                </Link>
                <button
                  type="button"
                  onClick={() => loadKin(true)}
                  disabled={kinLoading}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:opacity-40"
                >
                  <RefreshCw size={15} className={kinLoading ? "animate-spin" : ""} />
                  {kinLoading ? "Syncing..." : "Refresh"}
                </button>
              </div>
            </div>

            {kinError && (
              <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 px-5 py-3.5 text-sm text-rose-300">
                {kinError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard
                icon={<Coins size={18} />}
                iconTone="bg-cyan-400/10 text-cyan-300"
                label="KIN Balance"
                value={`${Number(kinStatus?.balance ?? activeProj.kin_balance ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`}
              />
              <StatCard
                icon={<Activity size={18} />}
                iconTone="bg-indigo-400/10 text-indigo-300"
                label="Mining Rate"
                value={
                  kinStatus?.miningRate != null ? `${kinStatus.miningRate} / hr` : "—"
                }
              />
              <StatCard
                icon={<Trophy size={18} />}
                iconTone="bg-violet-400/10 text-violet-300"
                label="My Rank"
                value={kinBoard?.parsed.rank != null ? `#${kinBoard.parsed.rank}` : "—"}
              />
              <StatCard
                icon={<Cpu size={18} />}
                iconTone={
                  (kinStatus?.isMining ?? activeProj.kin_is_mining)
                    ? "bg-emerald-400/10 text-emerald-300"
                    : "bg-sky-400/10 text-sky-300"
                }
                label="Miner Status"
                value={
                  !(kinStatus?.linked ?? activeProj.kin_linked)
                    ? "Unlinked"
                    : (kinStatus?.isMining ?? activeProj.kin_is_mining)
                      ? "Active"
                      : "Idle"
                }
              />
            </div>

            {kinEntries.length > 0 ? (
              <>
                <PodiumCards
                  items={kinEntries.slice(0, 3).map((r) => ({
                    id: r.key,
                    position: r.position as 1 | 2 | 3,
                    title: r.name,
                    subtitle: r.subtitle,
                    metric: `${r.score} pts`,
                  }))}
                />
                <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/90 backdrop-blur-sm">
                  <div className="border-b border-zinc-800/80 px-5 py-4">
                    <h3 className="text-base font-semibold text-white">Kin ID Leaderboard</h3>
                    <p className="text-xs text-zinc-400">{kinEntries.length} ranked entries</p>
                  </div>
                  <div className="sassy-scroll max-h-[340px] divide-y divide-zinc-800/50 overflow-y-auto">
                    {kinEntries.map((entry) => (
                      <div
                        key={entry.key}
                        className="flex items-center justify-between gap-3 px-5 py-3 text-sm tabular-nums hover:bg-zinc-900/50"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <RankBadge position={entry.position} />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-white">{entry.name}</div>
                            <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                              {entry.subtitle}
                            </div>
                          </div>
                        </div>
                        <span className="font-semibold text-white">{entry.score}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-8 text-center backdrop-blur-sm">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400">
                  <Trophy size={22} />
                </div>
                <h3 className="text-base font-semibold text-white">
                  {kinStatus?.linked
                    ? "No leaderboard rows returned yet"
                    : "Link Kin ID to unlock live analytics"}
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-400">
                  {kinStatus?.linked
                    ? `Current session is synced${kinBoard?.parsed.points != null ? ` (${kinBoard.parsed.points} pts)` : ""}. Rankings will appear once returned by Kin Identity.`
                    : "Connect your Kin ID session inside the workspace to track live balance, mining rate, and leaderboard rank."}
                </p>
                <Link
                  href="/project?slug=kin-id"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200"
                >
                  Open Kin ID Workspace <ArrowUpRight size={15} />
                </Link>
              </div>
            )}
          </section>
        )}

        {/* TAB CONTENT: TITAN X */}
        {data && activeProj && isActiveTitan && (
          <section role="tabpanel" aria-label="Titan X analytics" className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm sm:p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900 p-2.5">
                  <ProjectLogo slug={activeProj.slug} adapter={activeProj.adapter} name={activeProj.name} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-zinc-200">
                      {activeProj.name}
                    </h2>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-400">
                      <Ban size={12} />
                      Unavailable
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-zinc-400">
                    {activeProj.chain || "Canton Devnet"} · Archived telemetry
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl bg-zinc-900/70 px-4 py-2.5 text-sm font-medium text-zinc-500"
              >
                <Ban size={15} />
                Unavailable
              </button>
            </div>

            {txOverview?.enabled ? (
              <>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <StatCard
                    icon={<Activity size={18} />}
                    iconTone="bg-indigo-400/10 text-indigo-300"
                    label="Total Volume"
                    value={`$${txOverview.total_volume.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                  />
                  <StatCard
                    icon={<Gauge size={18} />}
                    iconTone="bg-cyan-400/10 text-cyan-300"
                    label="Today Volume"
                    value={`$${txOverview.daily_volume.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                  />
                  <StatCard
                    icon={<Sparkles size={18} />}
                    iconTone="bg-violet-400/10 text-violet-300"
                    label="Points"
                    value={`${txOverview.total_points} pts`}
                  />
                  <StatCard
                    icon={<Wallet size={18} />}
                    iconTone="bg-emerald-400/10 text-emerald-300"
                    label="USDCX Balance"
                    value={txOverview.total_balance_usdcx.toFixed(2)}
                  />
                </div>

                <PodiumCards
                  items={txRankAll.slice(0, 3).map((r) => ({
                    id: r.id,
                    position: r.position as 1 | 2 | 3,
                    title: r.profile_name,
                    subtitle: shortAddr(r.metamask_address),
                    metric: `$${Number(r.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`,
                    meta: `${r.points} pts · ${r.balance_usdcx.toFixed(0)} USDCX`,
                  }))}
                />

                <div className="report-charts grid gap-4 lg:grid-cols-12">
                  <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm sm:p-6 lg:col-span-5">
                    <h3 className="text-base font-semibold text-white">14-Day Volume</h3>
                    <p className="mb-4 text-xs text-zinc-400">Canton perp volume per UTC day</p>
                    <div className="daily-bars flex h-44 items-end gap-1.5 pt-2 sm:h-52 sm:gap-2">
                      {txTrend.map((day, idx) => {
                        const barH = Math.round((day.volume / txPeakVol) * 100);
                        return (
                          <div key={day.date} className="flex flex-1 flex-col items-center gap-1.5">
                            <div className="flex h-36 w-full flex-col justify-end sm:h-40">
                              {day.volume > 0 ? (
                                <div
                                  title={`${day.date}: $${day.volume.toLocaleString()} (${day.trades} orders)`}
                                  className="w-full rounded-t bg-cyan-400/85"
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

                  <div className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/90 backdrop-blur-sm lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-4">
                      <div>
                        <h3 className="text-base font-semibold text-white">Leaderboard</h3>
                        <p className="text-xs text-zinc-400">{txRankings.length} wallets · Ranked by volume</p>
                      </div>
                      <div className="relative w-full sm:w-48">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                        <input
                          aria-label="Filter Titan X leaderboard"
                          value={queryTx}
                          onChange={(e) => setQueryTx(e.target.value)}
                          placeholder="Search wallet..."
                          className="h-9 w-full rounded-xl border border-zinc-800 bg-zinc-900/90 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="sassy-scroll max-h-[300px] divide-y divide-zinc-800/50 overflow-y-auto">
                      {txRankings.map((row) => (
                        <div
                          key={row.id}
                          className="grid grid-cols-12 items-center px-5 py-3 text-xs tabular-nums transition hover:bg-zinc-900/55"
                        >
                          <span className="col-span-2 flex items-center sm:col-span-1">
                            <RankBadge position={row.position} />
                          </span>
                          <div className="col-span-5 min-w-0 pr-2">
                            <div className="truncate text-sm font-medium text-zinc-100">
                              {row.profile_name}
                            </div>
                            <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                              {shortAddr(row.metamask_address)}
                            </div>
                          </div>
                          <span className="hidden text-right text-zinc-400 sm:col-span-2 sm:block">
                            {row.balance_usdcx.toFixed(0)} USDCX
                          </span>
                          <span className="col-span-3 text-right font-medium text-zinc-200 sm:col-span-2">
                            ${Number(row.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                          </span>
                          <span className="col-span-2 text-right font-semibold text-indigo-300">
                            {row.points}
                          </span>
                        </div>
                      ))}
                      {!txRankings.length && (
                        <p className="py-10 text-center text-sm text-zinc-500">No matching Titan X wallets.</p>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-10 text-center text-sm text-zinc-400 backdrop-blur-sm">
                Titan X Testnet is currently unavailable.
              </div>
            )}
          </section>
        )}

        {/* TAB CONTENT: ANY CUSTOM / FUTURE PROJECT */}
        {data && activeProj && !isActive4d && !isActiveKin && !isActiveTitan && (
          <section role="tabpanel" aria-label={`${activeProj.name} analytics`} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5 backdrop-blur-sm sm:p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900 p-2.5">
                  <ProjectLogo slug={activeProj.slug} adapter={activeProj.adapter} name={activeProj.name} />
                </div>
                <div>
                  <h2 className="text-xl font-semibold tracking-tight text-white">{activeProj.name}</h2>
                  <p className="mt-0.5 text-sm text-zinc-400">
                    {activeProj.chain} · {activeProj.description || "Project analytics"}
                  </p>
                </div>
              </div>
              <Link
                href={`/project?slug=${encodeURIComponent(activeProj.slug)}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200"
              >
                Open Workspace <ArrowUpRight size={15} />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard
                icon={<CheckCircle2 size={18} />}
                iconTone="bg-emerald-400/10 text-emerald-300"
                label="Today"
                value={`${activeProj.checked_in_today} / ${activeProj.total_accounts}`}
              />
              <StatCard
                icon={<Sparkles size={18} />}
                iconTone="bg-indigo-400/10 text-indigo-300"
                label="Total Score"
                value={`${activeProj.total_score.toLocaleString()} pts`}
              />
              <StatCard
                icon={<Activity size={18} />}
                iconTone="bg-cyan-400/10 text-cyan-300"
                label="Pending"
                value={`${activeProj.pending_today}`}
              />
              <StatCard
                icon={<Cpu size={18} />}
                iconTone="bg-violet-400/10 text-violet-300"
                label="Chain"
                value={activeProj.chain}
              />
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
