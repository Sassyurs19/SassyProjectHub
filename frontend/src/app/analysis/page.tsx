"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { RunPanel } from "@/components/RunPanel";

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
  const peak = Math.max(1, ...trend.map(d => d.success + d.failed));
  const rankings = (data?.leaderboard || []).filter(a => a.has_private_key && a.metamask_address)
    .map((a, i) => ({ ...a, position: i + 1 }))
    .filter(a => (a.profile_name + " " + a.metamask_address).toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="min-h-screen">
      <Navbar user={user} />
      <main className="hub-main">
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
          <div className="grid gap-4 md:grid-cols-2">
            <section className="hub-card p-5">
              <div className="hub-head"><h2 className="font-semibold">Recent activity</h2><Link href="/history" className="hub-muted hover:text-white">History →</Link></div>
              <div className="hub-muted mt-1">Last 14 days · UTC</div>
              <div className="mt-5 flex h-28 items-end gap-1.5">
                {trend.map(d => <div key={d.date} tabIndex={0} className="group relative flex h-full flex-1 flex-col justify-end rounded bg-zinc-900"
                  aria-label={`${d.date}, ${d.success} successful, ${d.failed} failed`}>
                  <span className="absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-zinc-700 p-1 text-xs group-hover:block group-focus:block">{d.date.slice(5)} · {d.success} OK / {d.failed} failed</span>
                  <div className="bg-rose-400" style={{height: d.failed / peak * 100 + "%"}}/>
                  <div className="bg-emerald-400" style={{height: d.success / peak * 100 + "%"}}/>
                </div>)}
              </div>
              <div className="hub-head hub-muted mt-3"><span>{trend[0]?.date.slice(5)}</span>
                <span><span className="text-emerald-300">{trend.reduce((n,d)=>n+d.success,0)} successful</span> · <span className="text-rose-300">{trend.reduce((n,d)=>n+d.failed,0)} failed</span></span>Today</div>
            </section>
            <section className="hub-card p-5">
              <h2 className="font-semibold">Project breakdown</h2>
              <div className="hub-muted mt-1">Check-ins today</div>
              <div className="mt-3 max-h-44 space-y-4 overflow-y-auto">
                {data.projects.map(p => <Link href={`/project?slug=${encodeURIComponent(p.slug)}`} key={p.slug} className="block rounded-lg bg-zinc-900 p-3">
                  <div className="hub-head text-sm"><strong>{p.name}</strong><span>{p.total_score} pts</span></div>
                  <div className="mt-2 flex items-center gap-4">
                    <div className="h-1.5 flex-1 overflow-hidden rounded bg-zinc-700"><div className="h-full bg-indigo-300" style={{width: 100 * p.checked_in_today / (p.total_accounts || 1) + "%"}} /></div>
                    <span className="hub-muted">{p.checked_in_today} / {p.total_accounts}</span>
                  </div>
                </Link>)}
                {!data.projects.length && <p className="hub-muted">No projects yet.</p>}
              </div>
            </section>
          </div>
          <section className="hub-card">
            <div className="hub-head p-5">
              <div><h2 className="font-semibold">Leaderboard</h2><p className="hub-muted">Ranked by total points across projects</p></div>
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
        </>}
      </main>
    </div>
  );
}
