"use client";

import "../mobile-reports.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Fuel,
  RefreshCw,
  XCircle,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  fetchGlobalHistory,
  fetchMe,
  getCachedData,
  getCachedMe,
  GlobalHistoryRow,
  UserProfile,
  warmDashboardData,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

function shortAddr(addr: string) {
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function HistoryPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [rows, setRows] = useState<GlobalHistoryRow[]>(() =>
    isFirebaseConfigured ? getCachedData<{ history: GlobalHistoryRow[] }>("history:500")?.history || [] : []
  );
  const [loading, setLoading] = useState(() =>
    isFirebaseConfigured ? !getCachedData<{ history: GlobalHistoryRow[] }>("history:500") : true
  );
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | "Success" | "Failed" | "Skipped">("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [day, setDay] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [openDays, setOpenDays] = useState<Set<string>>(new Set());

  useEffect(() => {
    const project = new URLSearchParams(window.location.search).get("project");
    if (project) setProjectFilter(project);
  }, []);

  const load = useCallback(async () => {
    const [me, hist] = await Promise.all([fetchMe(), fetchGlobalHistory(500)]);
    setUser(me);
    setRows(hist.history);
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
      const cachedMe = getCachedMe();
      const cachedHist = getCachedData<{ history: GlobalHistoryRow[] }>("history:500");
      if (cachedMe) setUser(cachedMe);
      if (cachedHist?.history) {
        setRows(cachedHist.history);
        setLoading(false);
      }
      try {
        await load();
        warmDashboardData();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load history.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [load, router]);

  const activeRows = useMemo(
    () => rows.filter((r) => r.project_slug !== "titanx" && r.project_slug !== "kin-id"),
    [rows]
  );

  const projects = useMemo(
    () => Array.from(new Map(activeRows.map((r) => [r.project_slug, r.project_name])).entries()).sort(),
    [activeRows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (projectFilter !== "all" && r.project_slug !== projectFilter) return false;
      if (day && !r.timestamp.startsWith(day)) return false;
      if (!q) return true;
      return (
        r.profile_name.toLowerCase().includes(q) ||
        (r.metamask_address || "").toLowerCase().includes(q) ||
        (r.tx_hash || "").toLowerCase().includes(q) ||
        (r.order_id || "").toLowerCase().includes(q) ||
        (r.market || "").toLowerCase().includes(q) ||
        r.project_name.toLowerCase().includes(q)
      );
    });
  }, [projectFilter, rows, search, statusFilter, day]);

  const stats = useMemo(() => {
    let ok = 0;
    let fail = 0;
    let gasBnb = 0;
    let txVol = 0;
    let txFee = 0;
    let has4d = false;
    let hasTx = false;
    for (const r of filtered) {
      if (r.status === "Success") ok += 1;
      else if (r.status === "Failed") fail += 1;
      if (r.project_slug === "titanx" || r.action) {
        hasTx = true;
        txVol += Number(r.volume_usdcx || 0);
        txFee += Number(r.fee_usdcx || 0);
      } else {
        has4d = true;
        const f = parseFloat(r.fee_bnb || "0");
        if (!Number.isNaN(f)) gasBnb += f;
      }
    }
    return {
      total: filtered.length,
      ok,
      fail,
      gas: gasBnb.toFixed(6),
      txVol: txVol.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      txFee: txFee.toFixed(4),
      has4d,
      hasTx,
    };
  }, [filtered]);

  const todayUtc = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const dailyGroups = useMemo(() => {
    const map = new Map<string, GlobalHistoryRow[]>();
    for (const r of filtered) {
      const dateKey = (r.timestamp || "").slice(0, 10) || "Unknown";
      const list = map.get(dateKey);
      if (list) list.push(r);
      else map.set(dateKey, [r]);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([dateKey, items]) => {
        let ok = 0;
        let fail = 0;
        let skip = 0;
        let score = 0;
        let gasBnb = 0;
        let txVol = 0;
        let has4d = false;
        let hasTx = false;
        const projSet = new Set<string>();
        for (const r of items) {
          projSet.add(r.project_name);
          if (r.status === "Success") ok += 1;
          else if (r.status === "Failed") fail += 1;
          else if (r.status === "Skipped") skip += 1;
          if (r.project_slug === "titanx" || r.action) {
            hasTx = true;
            txVol += Number(r.volume_usdcx || 0);
          } else {
            has4d = true;
            score += Number(r.score_delta || 0);
            const f = parseFloat(r.fee_bnb || "0");
            if (!Number.isNaN(f)) gasBnb += f;
          }
        }
        return {
          date: dateKey,
          items,
          projects: Array.from(projSet),
          ok,
          fail,
          skip,
          score,
          gas: gasBnb.toFixed(6),
          txVol,
          has4d,
          hasTx,
        };
      });
  }, [filtered]);

  function toggleDay(dateKey: string) {
    setOpenDays((prev) => {
      const next = new Set(prev);
      if (next.has(dateKey)) next.delete(dateKey);
      else next.add(dateKey);
      return next;
    });
  }

  function toggleAllDays() {
    if (openDays.size === dailyGroups.length && dailyGroups.length > 0) {
      setOpenDays(new Set());
    } else {
      setOpenDays(new Set(dailyGroups.map((g) => g.date)));
    }
  }

  function exportCsv() {
    const headers = [
      "Timestamp",
      "Project",
      "Profile",
      "Address",
      "Region",
      "Action",
      "Market",
      "Side",
      "Size",
      "Price",
      "VolumeUSDCX",
      "FeeUSDCX",
      "OrderId",
      "Status",
      "ScoreDelta",
      "FeeBNB",
      "TxHash",
      "Error",
    ];
    const csvLines = [
      headers.join(","),
      ...filtered.map((r) =>
        [
          r.timestamp,
          r.project_name,
          r.profile_name,
          r.metamask_address,
          r.region,
          r.action || "checkin",
          r.market || "",
          r.side || "",
          r.size || "",
          r.price || "",
          String(r.volume_usdcx ?? ""),
          String(r.fee_usdcx ?? ""),
          r.order_id || "",
          r.status,
          String(r.score_delta || 0),
          r.fee_bnb || "0",
          r.tx_hash || "",
          r.error || "",
        ]
          .map((v) => {
            const cell = String(v ?? "").replace(/"/g, '""');
            return '"' + (/^\s*[=+@-]/.test(cell) ? "'" : "") + cell + '"';
          })
          .join(",")
      ),
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "project-hub-history.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="min-h-screen">
        <Navbar user={user} />
        <LoadingScreen />
      </div>
    );
  }

  const feeCardLabel = stats.hasTx && !stats.has4d ? "Volume" : "Gas Fees";
  const feeCardValue =
    stats.hasTx && !stats.has4d
      ? `$${stats.txVol}`
      : `${stats.gas} BNB`;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="report-phone history-phone mx-auto max-w-5xl px-4 pb-28 pt-8 sm:px-8 sm:pt-12">
        {/* Clean Header matching /more */}
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-white">History</h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              Latest {activeRows.length} records · Grouped by UTC day
            </p>
          </div>
          <div className="flex gap-2.5">
            <button
              className="hub-btn rounded-xl border-zinc-800 bg-zinc-950/90 px-4 py-2.5 hover:border-zinc-600 hover:bg-zinc-900"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                setError(null);
                try {
                  await load();
                } catch {
                  setError("Could not refresh history.");
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
              Refresh
            </button>
            <button
              className="hub-btn hub-primary rounded-xl px-4 py-2.5"
              onClick={exportCsv}
              disabled={!filtered.length}
            >
              <Download size={15} />
              Export CSV
            </button>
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

        {/* Spacious 4-Card Summary Row matching /more */}
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            icon={<CalendarDays size={18} />}
            iconTone="bg-violet-400/10 text-violet-300"
            label="Active Days"
            value={`${dailyGroups.length}`}
          />
          <StatCard
            icon={<CheckCircle2 size={18} />}
            iconTone="bg-emerald-400/10 text-emerald-300"
            label="Successful"
            value={`${stats.ok}`}
          />
          <StatCard
            icon={<AlertCircle size={18} />}
            iconTone={stats.fail > 0 ? "bg-rose-400/10 text-rose-300" : "bg-zinc-900 text-zinc-400"}
            label="Failed"
            value={`${stats.fail}`}
          />
          <StatCard
            icon={<Fuel size={18} />}
            iconTone="bg-cyan-400/10 text-cyan-300"
            label={feeCardLabel}
            value={feeCardValue}
          />
        </div>

        {/* Clean Filter Bar Card */}
        <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/90 p-4">
          <div className="history-controls grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <input
              className="hub-field rounded-xl border-zinc-800 bg-zinc-900/90 focus:border-zinc-600 focus:outline-none"
              type="search"
              placeholder="Search profile, address, or tx..."
              aria-label="Search history"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="hub-field rounded-xl border-zinc-800 bg-zinc-900/90 focus:border-zinc-600 focus:outline-none"
              aria-label="Project"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="all">All projects</option>
              {projectFilter !== "all" && !projects.some(([slug]) => slug === projectFilter) && (
                <option value={projectFilter}>{projectFilter}</option>
              )}
              {projects.map(([slug, name]) => (
                <option key={slug} value={slug}>
                  {name}
                </option>
              ))}
            </select>
            <select
              className="hub-field rounded-xl border-zinc-800 bg-zinc-900/90 focus:border-zinc-600 focus:outline-none"
              aria-label="Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            >
              <option value="all">All statuses</option>
              <option>Success</option>
              <option>Failed</option>
              <option>Skipped</option>
            </select>
            <input
              className="hub-field rounded-xl border-zinc-800 bg-zinc-900/90 focus:border-zinc-600 focus:outline-none"
              type="date"
              aria-label="UTC date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
            <button
              className="hub-btn rounded-xl border-zinc-800 bg-zinc-900/90 hover:border-zinc-600 hover:bg-zinc-800"
              onClick={() => {
                setSearch("");
                setProjectFilter("all");
                setDay("");
                setStatusFilter("all");
                window.history.replaceState(null, "", "/history");
              }}
            >
              Reset
            </button>
          </div>
        </section>

        {/* Sub-bar with count & Expand all */}
        {dailyGroups.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-zinc-400">
            <span>
              {dailyGroups.length} {dailyGroups.length === 1 ? "day" : "days"} · {stats.total} runs
              {stats.has4d && stats.hasTx && ` · $${stats.txVol} vol ($${stats.txFee} fees)`}
            </span>
            {dailyGroups.length > 1 && (
              <button
                type="button"
                onClick={toggleAllDays}
                className="font-medium text-zinc-300 transition hover:text-white"
              >
                {openDays.size === dailyGroups.length ? "Collapse all" : "Expand all"}
              </button>
            )}
          </div>
        )}

        {/* Individual /more-style Day Cards */}
        <div className="space-y-3">
          {dailyGroups.map((group) => {
            const isOpen = openDays.has(group.date) || Boolean(day);
            const isToday = group.date === todayUtc;
            const overallStatus =
              group.fail === 0 && group.ok > 0
                ? "Complete"
                : group.ok === 0 && group.fail > 0
                  ? "Failed"
                  : group.ok > 0
                    ? "Partial"
                    : "Skipped";

            const statusCls =
              overallStatus === "Complete"
                ? "bg-emerald-400/10 text-emerald-300"
                : overallStatus === "Failed"
                  ? "bg-rose-400/10 text-rose-300"
                  : overallStatus === "Partial"
                    ? "bg-sky-400/10 text-sky-300"
                    : "bg-zinc-800 text-zinc-300";

            const IconComponent =
              overallStatus === "Complete"
                ? CheckCircle2
                : overallStatus === "Failed"
                  ? XCircle
                  : overallStatus === "Partial"
                    ? Clock
                    : CalendarDays;

            return (
              <section
                key={group.date}
                className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950/90 transition hover:border-zinc-600"
              >
                <button
                  type="button"
                  onClick={() => toggleDay(group.date)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-4 px-5 py-4 text-left tabular-nums transition hover:bg-zinc-900/55 sm:px-6 sm:py-5"
                >
                  <div className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl sm:flex ${statusCls}`}>
                    <IconComponent size={20} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold tracking-tight text-white sm:text-lg">
                        {group.date}
                      </span>
                      {isToday && (
                        <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white">
                          Today
                        </span>
                      )}
                      {group.projects.map((p) => (
                        <span
                          key={p}
                          className="rounded-full bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-400"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-400">
                      <span>{group.items.length} runs</span>
                      <span className="text-emerald-300">{group.ok} ok</span>
                      {group.fail > 0 && <span className="text-rose-300">{group.fail} failed</span>}
                      {group.skip > 0 && <span className="text-zinc-500">{group.skip} skipped</span>}
                      <span className="text-zinc-500">· {isOpen ? "Hide details" : "View details"}</span>
                    </div>
                  </div>

                  <div className="hidden text-right sm:block">
                    {group.has4d && (
                      <div className="text-sm font-semibold text-white">+{group.score} pts</div>
                    )}
                    <div className="mt-0.5 text-xs text-zinc-500">
                      {group.has4d && `${group.gas} BNB`}
                      {group.has4d && group.hasTx && " · "}
                      {group.hasTx && `$${group.txVol.toLocaleString(undefined, { maximumFractionDigits: 0 })} vol`}
                    </div>
                  </div>

                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${statusCls}`}>
                    {overallStatus}
                  </span>

                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-white" : ""
                    }`}
                  />
                </button>

                {isOpen && (
                  <div className="divide-y divide-zinc-800/50 border-t border-zinc-800/80 bg-black/45">
                    {group.items.map((r) => {
                      const isTx = r.project_slug === "titanx" || Boolean(r.action);
                      return (
                        <div
                          key={r.project_slug + r.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-xs tabular-nums transition hover:bg-white/[0.02] sm:px-6"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-zinc-100">{r.profile_name}</span>
                              <span className="text-xs text-zinc-500">
                                {r.timestamp.slice(11, 16)} UTC
                              </span>
                              <span className="hidden font-[family-name:var(--font-mono)] text-[11px] text-zinc-600 sm:inline">
                                {shortAddr(r.metamask_address)}
                              </span>
                            </div>
                            {r.error && (
                              <div className="mt-1 break-all text-xs text-rose-300">{r.error}</div>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            {isTx ? (
                              <span className="text-xs text-zinc-300">
                                {r.market ? `${r.market} ` : ""}
                                {r.volume_usdcx ? `$${Number(r.volume_usdcx).toLocaleString()}` : r.action || ""}
                              </span>
                            ) : (
                              <>
                                <span className="hidden text-xs text-zinc-500 sm:inline">
                                  {r.region} · {r.fee_bnb || "0"} BNB
                                </span>
                                <span className="text-xs font-medium text-zinc-200">
                                  +{r.score_delta || 0} pts
                                </span>
                              </>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                                r.status === "Success"
                                  ? "bg-emerald-400/10 text-emerald-300"
                                  : r.status === "Failed"
                                    ? "bg-rose-400/10 text-rose-300"
                                    : "bg-zinc-800 text-zinc-300"
                              }`}
                            >
                              {r.status}
                            </span>
                            {!isTx && r.tx_hash && (
                              <a
                                target="_blank"
                                rel="noreferrer"
                                href={`https://bscscan.com/tx/${r.tx_hash}`}
                                title={r.tx_hash}
                                className="inline-flex items-center gap-1 text-xs text-indigo-300 transition hover:text-indigo-200"
                              >
                                Tx <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          {!filtered.length && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-10 text-center text-sm text-zinc-400">
              {rows.length ? "No matches. Reset filters to see all records." : "No activity yet."}
            </div>
          )}
        </div>
      </main>
    </div>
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
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/90 p-5">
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
