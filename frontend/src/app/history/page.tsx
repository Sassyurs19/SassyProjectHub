"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { Download, ExternalLink, Search } from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  fetchGlobalHistory,
  fetchMe,
  GlobalHistoryRow,
  UserProfile,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

function shortAddr(addr: string) {
  if (!addr) return "-";
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
}

export default function HistoryPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [rows, setRows] = useState<GlobalHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | "Success" | "Failed">("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    const [me, hist] = await Promise.all([fetchMe(), fetchGlobalHistory(250)]);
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
      try {
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load history.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [load, router]);

  const projects = useMemo(
    () => Array.from(new Set(rows.map((r) => r.project_name))).sort(),
    [rows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (projectFilter !== "all" && r.project_name !== projectFilter) return false;
      if (!q) return true;
      return (
        r.profile_name.toLowerCase().includes(q) ||
        r.metamask_address.toLowerCase().includes(q) ||
        r.tx_hash.toLowerCase().includes(q) ||
        r.project_name.toLowerCase().includes(q)
      );
    });
  }, [projectFilter, rows, search, statusFilter]);

  function exportCsv() {
    const headers = [
      "Timestamp",
      "Project",
      "Profile",
      "Address",
      "Region",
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
          r.status,
          String(r.score_delta || 0),
          r.fee_bnb || "0",
          r.tx_hash || "",
          (r.error || "").replace(/"/g, '""'),
        ]
          .map((v) => `"${v}"`)
          .join(",")
      ),
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sassyproject-hub-history.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return <LoadingScreen title="SASSYPROJECT HUB" subtitle="LOADING BUZZ HISTORY..." />;
  }

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:py-8">
        <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Check-In History
            </h1>
            <p className="text-xs text-zinc-400 sm:text-sm">
              Complete audit ledger of every Buzz execution across all projects.
            </p>
          </div>

          <button
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-800/60 bg-zinc-950 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-900/60 disabled:opacity-40 sm:w-auto"
          >
            <Download className="h-4 w-4" />
            Export CSV ({filtered.length})
          </button>
        </div>

        {/* Filters */}
        <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(["all", "Success", "Failed"] as const).map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  statusFilter === s
                    ? "bg-white text-black"
                    : "border border-zinc-800/60 bg-zinc-950 text-zinc-400 hover:text-white"
                }`}
              >
                {s === "all" ? `All (${rows.length})` : s}
              </button>
            ))}

            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="ml-auto rounded-lg border border-zinc-800/60 bg-black px-3 py-1.5 text-xs text-white focus:border-zinc-800/60 focus:outline-none sm:ml-0"
            >
              <option value="all">All Projects</option>
              {projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search profile, tx, 0x..."
              className="w-full rounded-xl border border-zinc-800/60 bg-black py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-zinc-800/60 focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800/60 bg-[#050505] py-14 text-center text-sm text-zinc-400">
            No check-in history matches your filters yet.
          </div>
        ) : (
          <>
            {/* Mobile Clean Ledger Cards */}
            <div className="space-y-2.5 md:hidden">
              {filtered.map((item) => (
                <div
                  key={`${item.project_slug}-${item.id}`}
                  className="rounded-2xl border border-zinc-800/60 bg-[#050505]/90 p-4 backdrop-blur-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-white">
                        {item.profile_name}
                      </div>
                      <div className="mt-0.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                        {shortAddr(item.metamask_address)}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold ${
                          item.status === "Success"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {item.status.toUpperCase()}
                      </span>
                      <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-white">
                        {item.score_delta ? `+${item.score_delta} pts` : "0 pts"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-800/60] pt-2.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
                    <span className="text-zinc-200">{item.project_name}</span>
                    <span>·</span>
                    <span>{item.region}</span>
                    <span>·</span>
                    <span>{item.timestamp.replace("T", " ").slice(0, 16)} UTC</span>
                    {item.fee_bnb && item.fee_bnb !== "0" && (
                      <>
                        <span>·</span>
                        <span>{item.fee_bnb} BNB</span>
                      </>
                    )}
                  </div>

                  <div className="mt-2.5 text-xs">
                    {item.tx_hash ? (
                      <a
                        href={`https://bscscan.com/tx/${item.tx_hash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/60 bg-black px-2.5 py-1.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-200 hover:border-zinc-800/60 hover:text-white"
                      >
                        BscScan: {shortAddr(item.tx_hash)} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : item.error ? (
                      <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-2.5 py-1.5 text-[11px] text-rose-300 break-words">
                        {item.error}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl border border-zinc-800/60 bg-[#050505] md:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800/60 bg-zinc-950 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">Timestamp (UTC)</th>
                      <th className="px-4 py-3">Project</th>
                      <th className="px-4 py-3">Profile</th>
                      <th className="px-4 py-3">Region</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Fee (BNB)</th>
                      <th className="px-4 py-3">Score</th>
                      <th className="px-4 py-3">Transaction / Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900/80">
                    {filtered.map((item) => (
                      <tr key={`${item.project_slug}-${item.id}`} className="hover:bg-zinc-900/80]">
                        <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                          {item.timestamp.replace("T", " ").slice(0, 19)}
                        </td>
                        <td className="px-4 py-3 text-zinc-200">{item.project_name}</td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-white">{item.profile_name}</div>
                          <div className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                            {shortAddr(item.metamask_address)}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-zinc-300">
                          {item.region}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold ${
                              item.status === "Success"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {item.status.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                          {item.fee_bnb || "0"}
                        </td>
                        <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-white">
                          {item.score_delta ? `+${item.score_delta}` : "0"}
                        </td>
                        <td className="px-4 py-3">
                          {item.tx_hash ? (
                            <a
                              href={`https://bscscan.com/tx/${item.tx_hash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300 underline decoration-zinc-600 hover:text-white"
                            >
                              {shortAddr(item.tx_hash)} <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-rose-300">{item.error || "-"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
