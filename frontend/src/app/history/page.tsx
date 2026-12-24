"use client";

import "../mobile-reports.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { Download, ExternalLink, RefreshCw } from "lucide-react";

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
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function HistoryPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [rows, setRows] = useState<GlobalHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | "Success" | "Failed" | "Skipped">("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [day,setDay] = useState("");
  const [refreshing,setRefreshing] = useState(false);
  useEffect(() => {
    const project = new URLSearchParams(window.location.search).get("project");
    if (project) setProjectFilter(project);
  }, []);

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
    () => Array.from(new Map(rows.map(r => [r.project_slug,r.project_name])).entries()).sort(),
    [rows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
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
          .map(v => {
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
    return <LoadingScreen />;
  }

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="hub-main report-phone history-phone">
        <header className="hub-head">
          <div><h1 className="hub-title">History</h1><p className="hub-muted mt-1">Latest {rows.length} records · Times in UTC</p></div>
          <div className="flex gap-2">
            <button className="hub-btn" disabled={refreshing} onClick={async () => {
              setRefreshing(true);
              setError(null);
              try { await load(); } catch { setError("Could not refresh history."); } finally { setRefreshing(false); }
            }}><RefreshCw size={15} className={refreshing ? "animate-spin" : ""}/>Refresh</button>
            <button className="hub-btn hub-primary" onClick={exportCsv} disabled={!filtered.length}><Download size={15}/> Export CSV</button>
          </div>
        </header>
        {error && <p role="alert" className="text-rose-300">{error}</p>}
        <section className="hub-card">
          <div className="history-controls grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            <input className="hub-field" type="search" placeholder="Profile, address or transaction" aria-label="Search history" value={search} onChange={e=>setSearch(e.target.value)}/>
            <select className="hub-field" aria-label="Project" value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}>
              <option value="all">All projects</option>
              {projectFilter !== "all" && !projects.some(([slug])=>slug===projectFilter) && <option value={projectFilter}>{projectFilter}</option>}
              {projects.map(([slug,name])=><option key={slug} value={slug}>{name}</option>)}
            </select>
            <select className="hub-field" aria-label="Status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="all">All statuses</option><option>Success</option><option>Failed</option><option>Skipped</option>
            </select>
            <input className="hub-field" type="date" aria-label="UTC date" value={day} onChange={e=>setDay(e.target.value)}/>
            <button className="hub-btn" onClick={()=>{setSearch(""); setProjectFilter("all"); setDay(""); setStatusFilter("all"); window.history.replaceState(null,"","/history");}}>Reset</button>
          </div>
          <div className="hub-head hub-muted bg-zinc-900 px-5 py-3">
            <span>{stats.total} records · <span className="text-emerald-300">{stats.ok} successful</span> · <span className="text-rose-300">{stats.fail} failed</span></span>
            <span>
              {stats.has4d && `${stats.gas} BNB fees`}
              {stats.has4d && stats.hasTx && " · "}
              {stats.hasTx && `$${stats.txVol} Vol ($${stats.txFee} USDCX fees)`}
            </span>
          </div>
          {filtered.map(r => {
            const isTx = r.project_slug === "titanx" || Boolean(r.action);
            return (
              <details className="hub-row" key={r.project_slug + r.id}>
                <summary className="flex cursor-pointer list-none items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">
                      {r.profile_name}
                      {isTx && r.action && (
                        <span className="ml-2 font-[family-name:var(--font-mono)] text-[10px] uppercase text-zinc-400">
                          [{r.action.replace("_", " ")}]
                        </span>
                      )}
                    </div>
                    <div className="hub-muted truncate">
                      <span className="desktop-time">{r.project_name} · {r.timestamp.slice(0,16).replace("T"," ")}</span>
                      <span className="hidden phone-time">{r.project_name}</span>
                    </div>
                  </div>
                  {isTx ? (
                    <>
                      <span className="hidden w-36 text-right font-[family-name:var(--font-mono)] text-xs text-zinc-300 sm:inline">
                        {r.market ? `${r.market} ${(r.side || "").toUpperCase()}` : "Account"}
                      </span>
                      <span className="hidden w-24 text-right font-[family-name:var(--font-mono)] text-xs sm:inline">
                        {r.volume_usdcx ? `$${Number(r.volume_usdcx).toLocaleString()}` : "—"}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="hidden w-36 text-right text-zinc-400 sm:inline">{r.fee_bnb || "0"} BNB</span>
                      <span className="hidden w-24 text-right sm:inline">{r.score_delta || 0} pts</span>
                    </>
                  )}
                  <span className={`w-20 rounded-full py-1 text-center text-xs ${r.status==="Success" ? "bg-emerald-400/10 text-emerald-300" : r.status==="Failed" ? "bg-rose-400/10 text-rose-300" : "bg-zinc-800 text-zinc-300"}`}>{r.status}</span>
                  <span className="hidden phone-line">
                    <time dateTime={r.timestamp}>{r.timestamp.slice(0,16).replace("T"," ")}</time>
                    <span>{isTx ? (r.volume_usdcx ? `$${Number(r.volume_usdcx).toLocaleString()}` : (r.action || "")) : `${r.score_delta || 0} pts`}</span>
                  </span>
                  <span aria-hidden>⌄</span>
                </summary>
                <div className="hub-muted mt-3 space-y-1 break-all rounded-xl bg-zinc-900 p-3">
                  <p>{r.metamask_address || "No address recorded"}</p>
                  {isTx ? (
                    <p>
                      {r.action || "titanx"} {r.market ? `· ${r.market} ${r.side || ""} · size ${r.size || "0"} @ $${r.price || "0"}` : ""}
                      {r.volume_usdcx ? ` · Vol $${Number(r.volume_usdcx).toLocaleString()} · Fee ${r.fee_usdcx || 0} USDCX` : ""}
                      {r.order_id ? ` · Order ${r.order_id}` : ""}
                    </p>
                  ) : (
                    <p>{r.region} · {r.score_delta || 0} pts · {r.fee_bnb || "0"} BNB</p>
                  )}
                  {r.error && <p className="text-rose-300">{r.error}</p>}
                  {!isTx && r.tx_hash && <a className="inline-flex items-center gap-1 text-indigo-200 underline" target="_blank" rel="noreferrer" href={`https://bscscan.com/tx/${r.tx_hash}`}>View {shortAddr(r.tx_hash)} on BscScan <ExternalLink size={12}/></a>}
                </div>
              </details>
            );
          })}
          {!filtered.length && <p className="hub-empty">{rows.length ? "No matches. Reset filters to see all records." : "No activity yet."}</p>}
        </section>
      </main>
    </div>
  );
}
