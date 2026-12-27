"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowLeft, Ban, Plus, RefreshCw, ShieldCheck, Trash2, Zap } from "lucide-react";
import { RunPanel } from "@/components/RunPanel";
import { FourDLabsRoadmap } from "@/components/FourDLabsRoadmap";
import { ImportCsvModal } from "@/components/ImportCsvModal";
import { KinMinerDashboard } from "@/components/KinMinerDashboard";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProfileDrawer } from "@/components/ProfileDrawer";
import { ProjectLogo } from "@/components/ProjectLogo";
import {
  AccountRow,
  deleteProfile,
  fetchMe,
  fetchWalletBalances,
  fetchWorkspace,
  getCachedData,
  getCachedMe,
  streamBuzz,
  streamVerifyProject,
  UserProfile,
  WalletBalanceEntry,
  WorkspaceResponse,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

const REGIONS = [
  { code: "ASN", label: "ASN · Asia" },
  { code: "NAM", label: "NAM · North America" },
  { code: "EUR", label: "EUR · Europe" },
  { code: "AFR", label: "AFR · Africa" },
  { code: "SAM", label: "SAM · South America" },
  { code: "OCE", label: "OCE · Oceania" },
];

function shortAddr(addr: string) {
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function ProjectWorkspaceInner() {
  const router = useRouter();
  const params = useSearchParams();
  const slug = params.get("slug") || "4dlabs";

  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(() =>
    isFirebaseConfigured ? getCachedData<WorkspaceResponse>(`workspace:${slug}`) : null
  );
  const [loading, setLoading] = useState(() =>
    isFirebaseConfigured && slug.toLowerCase() !== "titanx"
      ? !getCachedData<WorkspaceResponse>(`workspace:${slug}`)
      : slug.toLowerCase() !== "titanx"
  );
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "done" | "verified">("all");
  const [sortBy, setSortBy] = useState<"name" | "points">("name");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);

  // Buzz & Verify state
  const [region, setRegion] = useState("ASN");
  const [buzzingAll, setBuzzingAll] = useState(false);
  const [verifiedPending, setVerifiedPending] = useState<string[] | null>(null);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [buzzingSingleId, setBuzzingSingleId] = useState<string | null>(null);
  const [buzzProgress, setBuzzProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [buzzLogs, setBuzzLogs] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [balances, setBalances] = useState<Record<string, WalletBalanceEntry>>({});
  const [totalUsdt, setTotalUsdt] = useState<number | null>(null);
  const [loadingBalances, setLoadingBalances] = useState(false);

  const loadBalances = useCallback(async (force = false) => {
    if (slug.toLowerCase() === "titanx") return;
    setLoadingBalances(true);
    try {
      const res = await fetchWalletBalances(slug, force);
      setBalances(res.balances || {});
      setTotalUsdt(res.total_usdt);
    } catch {
      // Keep UI usable if live balance endpoint is still deploying or RPC is busy.
    } finally {
      setLoadingBalances(false);
    }
  }, [slug]);

  async function removeProfile(account: AccountRow) {
    if (!window.confirm(`Delete ${account.profile_name} and its stored key from every project? Keep an independent backup before deleting. History will remain.`)) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteProfile(account.id);
      setCheckedIds(new Set());
      setWorkspace(ws => ws && ({ ...ws, accounts: ws.accounts.filter(a => a.id !== account.id) }));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not refresh profiles. Reload to check deletion.");
    } finally {
      setDeleting(false);
    }
  }

  const reload = useCallback(async () => {
    if (slug.toLowerCase() === "titanx") {
      const me = await fetchMe();
      setUser(me);
      return;
    }
    const [me, ws] = await Promise.all([fetchMe(), fetchWorkspace(slug)]);
    setUser(me);
    setWorkspace(ws);
    setCheckedIds(new Set());
    if (ws.project?.default_region) {
      setRegion(ws.project.default_region);
    }
    void loadBalances(false);
  }, [loadBalances, slug]);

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
        await reload();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load workspace.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [reload, router]);

  const accounts = useMemo(() => {
    const list = (workspace?.accounts || []).filter(a => a.enabled && a.has_private_key && a.metamask_address);
    list.sort((a, b) => {
      if (sortBy === "points") {
        const diff = (b.total_score || 0) - (a.total_score || 0);
        if (diff !== 0) return diff;
        if (b.streak !== a.streak) return b.streak - a.streak;
      }
      return a.profile_name.localeCompare(b.profile_name, undefined, { numeric: true });
    });
    return list;
  }, [workspace, sortBy]);

  const selectedAccount: AccountRow | null = useMemo(
    () => accounts.find((a) => a.id === selectedId) || null,
    [accounts, selectedId]
  );

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      if (filter === "verified" && (a.checked_in_today || !verifiedPending?.includes(a.id))) return false;
      if (filter === "pending" && a.checked_in_today) return false;
      if (filter === "done" && !a.checked_in_today) return false;
      if (!q) return true;
      return (
        a.profile_name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.chrome_dir.toLowerCase().includes(q) ||
        a.metamask_address.toLowerCase().includes(q) ||
        a.discord_name.toLowerCase().includes(q) ||
        a.twitter_name.toLowerCase().includes(q)
      );
    });
  }, [accounts, filter, search, verifiedPending]);

  const readyToBuzzCount = accounts.filter(
    (a) => !a.checked_in_today && a.has_private_key && Boolean(a.metamask_address)
  ).length;
  function toggleCheckbox(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    const visibleIds = filteredAccounts.map((a) => a.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => checkedIds.has(id));
    setCheckedIds(allSelected ? new Set() : new Set(visibleIds));
  }

  async function runBuzz(options: { singleId?: string | null; selectedOnly?: boolean }) {
    const { singleId = null, selectedOnly = false } = options;
    const selectedList = singleId ? null : pendingTargets.map(a => a.id);
    if (!singleId && !selectedList?.length) return;

    if (singleId) {
      setBuzzingSingleId(singleId);
    } else {
      setBuzzingAll(true);
    }
    setBuzzProgress({ current: 0, total: selectedList?.length || accounts.length });
    setBuzzLogs([`> Starting Buzz (Region: ${region})...`]);

    try {
      await streamBuzz(
        slug,
        {
          profile_id: singleId,
          profile_ids: selectedList,
          region,
        },
        (ev) => {
          if (ev.type === "start") {
            setBuzzProgress({ current: 0, total: ev.total || 0 });
            setBuzzLogs((prev) => [
              ...prev,
              `> Queued ${ev.total} wallet(s) on ${ev.project || slug}`,
            ]);
          } else if (ev.type === "progress") {
            setBuzzProgress({ current: Math.max(0, (ev.index || 1) - 1), total: ev.total || 0 });
            setBuzzLogs(prev => [...prev, `Processing ${ev.profile_name || ev.index}`]);
          } else if (ev.type === "result") {
            setBuzzProgress(prev => ({ ...prev, current: prev.current + 1 }));
            const detail =
              ev.status === "Success"
                ? `SUCCESS (+${ev.score_delta} pts) · Tx ${shortAddr(ev.tx_hash || "")}`
                : ev.status === "Skipped"
                ? `SKIPPED (${ev.reason || "Already done"})`
                : `FAILED (${ev.error || "Unknown error"})`;
            setBuzzLogs((prev) => [...prev, `[${ev.profile_name}] ${detail}`]);
          } else if (ev.type === "done") {
            setBuzzLogs((prev) => [
              ...prev,
              `✓ Done -> Success: ${ev.success} | Skipped: ${ev.skipped} | Failed: ${ev.failed}`,
            ]);
          } else if (ev.type === "error") {
            setBuzzLogs((prev) => [...prev, `! Error: ${ev.detail}`]);
          }
        }
      );
      if (selectedOnly) setCheckedIds(new Set());
      await reload();
    } catch (err) {
      setBuzzLogs((prev) => [
        ...prev,
        `! Buzz error: ${err instanceof Error ? err.message : "Failed"}`,
      ]);
    } finally {
      setBuzzingAll(false);
      setBuzzingSingleId(null);
    }
  }

  async function runVerify(selectedOnly = false) {
    const selectedList = selectedOnly ? Array.from(checkedIds) : null;
    const pending: string[] = [];
    setVerifiedPending([]);
    if (filter === "verified") setFilter("all");
    setVerifyingAll(true);
    setBuzzProgress({ current: 0, total: selectedList?.length || accounts.length });
    setBuzzLogs(["> Verifying wallets live on dapp.4dlabs.space & BSC Mainnet..."]);

    try {
      await streamVerifyProject(
        slug,
        { profile_ids: selectedList },
        (ev) => {
          if (ev.type === "start") {
            setBuzzProgress({ current: 0, total: ev.total || 0 });
            setBuzzLogs((prev) => [
              ...prev,
              `> Checking ${ev.total} wallet(s) against 4DLabs website...`,
            ]);
          } else if (ev.type === "progress") {
            setBuzzProgress({ current: Math.max(0, (ev.index || 1) - 1), total: ev.total || 0 });
            setBuzzLogs(prev => [...prev, `Processing ${ev.profile_name || ev.index}`]);
          } else if (ev.type === "result") {
            setBuzzProgress(prev => ({ ...prev, current: prev.current + 1 }));
            if (ev.status === "VerifiedPending" && ev.profile_id) pending.push(ev.profile_id);
            const parts: string[] = [];
            if (ev.website_score !== undefined && ev.website_score !== null) {
              parts.push(`4D Points: ${ev.website_score}`);
            }
            if (ev.checkin_score !== undefined && ev.checkin_score !== null) {
              const socRef = (ev.social_score || 0) + (ev.refer_score || 0);
              parts.push(`CI: ${ev.checkin_score}, Social/Ref: ${socRef}`);
            }
            if (ev.cumulative_rank && ev.cumulative_rank > 0) {
              parts.push(`Rank #${ev.cumulative_rank}`);
            }
            const scoreTag = parts.length > 0 ? ` · ${parts.join(" · ")}` : "";
            const detail =
              ev.status === "VerifiedDone"
                ? `DONE TODAY (${ev.reason || "4DLabs"})${scoreTag}`
                : ev.status === "VerifiedPending"
                ? `PENDING TODAY${scoreTag}`
                : ev.status === "Skipped"
                ? `SKIPPED (${ev.reason || "Missing address or key"})`
                : `ERROR (${ev.error || "Check failed"})`;
            setBuzzLogs((prev) => [...prev, `[${ev.profile_name}] ${detail}`]);
          } else if (ev.type === "done") {
            setBuzzLogs((prev) => [
              ...prev,
              `✓ Verify complete -> Done Today: ${ev.done_today} | Pending Buzz: ${ev.pending_today} | Unavailable: ${ev.unready}`,
            ]);
          } else if (ev.type === "error") {
            setBuzzLogs((prev) => [...prev, `! Error: ${ev.detail}`]);
          }
        }
      );
      await reload();
      setVerifiedPending(pending);
      if (pending.length) {
        setFilter("verified");
        setSearch("");
      }
    } catch (err) {
      setBuzzLogs((prev) => [
        ...prev,
        `! Verify error: ${err instanceof Error ? err.message : "Failed"}`,
      ]);
    } finally {
      setVerifyingAll(false);
    }
  }

  if (loading) {
    return <LoadingScreen title="PROJECT HUB" subtitle={`LOADING ${slug.toUpperCase()}...`} />;
  }

  const project = workspace?.project;
  const isTitanX = project?.adapter === "titanx" || slug.toLowerCase() === "titanx";
  const isKin = project?.adapter === "kin" || slug.toLowerCase() === "kin-id";
  const busy = buzzingAll || verifyingAll || !!buzzingSingleId || deleting;
  const selected = checkedIds.size;
  const completed = accounts.length - readyToBuzzCount;
  const pendingTargets = accounts.filter(a => !a.checked_in_today &&
    (selected ? checkedIds.has(a.id) : verifiedPending === null || verifiedPending.includes(a.id)));
  const canBuzz = pendingTargets.length > 0;
  return (
    <div className="min-h-screen">
      <Navbar user={user} />
      {isKin ? (
        <KinMinerDashboard />
      ) : isTitanX ? (
        <main className="hub-main">
          <div className="mx-auto max-w-md rounded-2xl border border-zinc-800/80 bg-[#050505]/95 p-8 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-400">
              <Ban className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold text-white">Titan X Testnet Unavailable</h1>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              This project workspace is currently unavailable and cannot be accessed.
            </p>
            <Link
              href="/projects"
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200"
            >
              <ArrowLeft size={14} /> Back to Projects
            </Link>
          </div>
        </main>
      ) : (
      <main className="hub-main">
        <Link href="/projects" className="hub-muted inline-flex items-center gap-2 hover:text-white"><ArrowLeft size={14}/> Projects</Link>
        <header className="hub-head">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-black p-2">
              <ProjectLogo slug={slug} adapter={project?.adapter} name={project?.name || slug} />
            </div>
            <div>
              <h1 className="hub-title">{project?.name || slug}</h1>
              <p className="hub-muted mt-1 flex flex-wrap items-center gap-2">
                <span>
                  {project?.chain} · {completed} of {accounts.length} checked in today · {project?.total_score ?? 0} points
                </span>
                {totalUsdt !== null && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-emerald-300">
                    Total ~${totalUsdt.toFixed(2)} USDT
                    <button
                      type="button"
                      onClick={() => loadBalances(true)}
                      disabled={loadingBalances}
                      title="Refresh live balances"
                      className="ml-0.5 hover:text-white disabled:opacity-40"
                    >
                      <RefreshCw size={10} className={loadingBalances ? "animate-spin" : ""} />
                    </button>
                  </span>
                )}
              </p>
            </div>
          </div>
          <button className="hub-btn" disabled={busy} onClick={() => setImportOpen(true)}><Plus size={16}/> Add profiles</button>
        </header>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        {project?.adapter === "4dlabs" && <FourDLabsRoadmap />}
        {project?.adapter === "4dlabs" && <div className="hub-head">
          <button className="hub-btn" disabled={busy || !accounts.length} onClick={() => runVerify(!!selected)}>
            <ShieldCheck size={16}/>{verifyingAll ? "Verifying..." : "Verify with 4DLabs"}{selected ? ` (${selected})` : ""}
          </button>
          <div className="flex flex-wrap gap-2">
            <select className="hub-field" aria-label="Buzz region" value={region} disabled={busy} onChange={e => setRegion(e.target.value)}>
              {REGIONS.map(r => <option key={r.code} value={r.code}>{r.label}</option>)}
            </select>
            <button className="hub-btn hub-primary" disabled={busy || !canBuzz} onClick={() => runBuzz({ selectedOnly: !!selected })}>
              <Zap size={15}/>{buzzingAll ? "Running..." : selected ? `Buzz selected (${pendingTargets.length})` : `Buzz all pending (${pendingTargets.length})`}
            </button>
          </div>
        </div>}
        {verifiedPending !== null && !busy && !selected && (
          <div className="hub-head hub-muted" role="status">
            <span>{pendingTargets.length} confirmed pending in the last verification. Buzz all targets only these wallets.</span>
            <button className="underline" onClick={() => { setVerifiedPending(null); setFilter("all"); }}>Show all wallets</button>
          </div>
        )}
        <RunPanel lines={buzzLogs} progress={buzzProgress} busy={busy} close={() => setBuzzLogs([])} />
        <section className="hub-card">
          <div className="hub-head p-4">
            <input aria-label="Search profiles" placeholder="Search name, wallet or email" className="hub-field w-full sm:w-72"
              value={search} onChange={e => { setSearch(e.target.value); setCheckedIds(new Set()); }} />
            <div className="flex flex-wrap gap-2">
              <select aria-label="Check-in filter" className="hub-field" value={filter} onChange={e => { setFilter(e.target.value as typeof filter); if (e.target.value !== "verified") setVerifiedPending(null); setCheckedIds(new Set()); }}>
                {verifiedPending !== null && <option value="verified">Verified pending ({accounts.filter(a => !a.checked_in_today && verifiedPending.includes(a.id)).length})</option>}
                <option value="all">All ({accounts.length})</option><option value="done">Checked in ({completed})</option>
                <option value="pending">Pending ({readyToBuzzCount})</option>
              </select>
              <select aria-label="Sort profiles" className="hub-field" value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)}>
                <option value="name">Name A–Z</option><option value="points">Highest points</option>
              </select>
            </div>
          </div>
          <div className="hub-row hub-head hub-muted">
            <label className="flex items-center gap-3"><input type="checkbox" disabled={!filteredAccounts.length || busy} checked={!!filteredAccounts.length && filteredAccounts.every(a => checkedIds.has(a.id))} onChange={toggleAllVisible}/> Select visible ({filteredAccounts.length})</label>
            {selected ? <button onClick={() => setCheckedIds(new Set())}>Clear selection</button> : <Link href="/profiles">Manage profiles</Link>}
          </div>
          {filteredAccounts.map((a) => {
            const bal = balances[(a.metamask_address || "").toLowerCase()];
            return (
              <div key={a.id} className="hub-row flex items-center gap-3">
                <input type="checkbox" disabled={busy} aria-label={`Select ${a.profile_name}`} checked={checkedIds.has(a.id)} onChange={() => toggleCheckbox(a.id)} />
                <button disabled={busy} className="min-w-0 flex-1 text-left hover:text-indigo-300" onClick={() => setSelectedId(a.id)}>
                  <span className="block truncate font-medium">{a.profile_name}</span>
                  <span className="hub-muted font-mono">{shortAddr(a.metamask_address)}</span>
                </button>
                <div className="w-24 text-right font-[family-name:var(--font-mono)]">
                  <div className="text-xs font-medium text-emerald-300">
                    {bal ? `~$${bal.total_usdt.toFixed(2)}` : loadingBalances ? "..." : "—"}
                  </div>
                  <div className="text-[10px] text-zinc-500">
                    {bal ? `${bal.bnb} BNB` : "~USDT"}
                  </div>
                </div>
                <span className="hidden w-20 text-right text-zinc-400 sm:block">{a.streak}d streak</span>
                <div className="w-20 text-right">{a.total_score} pts
                  <div className={a.checked_in_today ? "text-xs text-emerald-300" : "text-xs text-zinc-400"}>{a.checked_in_today ? "Checked in" : "Pending"}</div>
                </div>
                <button className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-rose-300 hover:bg-rose-400/10" disabled={busy}
                  aria-label={`Delete ${a.profile_name}`} onClick={() => removeProfile(a)}>
                  <Trash2 size={16}/><span className="hidden sm:inline">Delete</span>
                </button>
              </div>
            );
          })}
          {!filteredAccounts.length && <p className="hub-empty">{accounts.length ? "No matching profiles." : "Add a MetaMask address and matching private key to get started."}</p>}
        </section>
        <div className="hub-head hub-muted"><Link href="/profiles?view=incomplete">Review incomplete profiles</Link><Link href={`/history?project=${encodeURIComponent(slug)}`}>View project history →</Link></div>
      </main>
      )}

      <ProfileDrawer
        account={selectedAccount}
        projectName={project?.name || slug}
        balance={selectedAccount ? balances[(selectedAccount.metamask_address || "").toLowerCase()] || null : null}
        onClose={() => setSelectedId(null)}
        onSaved={reload}
        onBuzzSingle={project?.adapter === "4dlabs" ? (pid) => { setSelectedId(null); return runBuzz({ singleId: pid }); } : undefined}
        buzzingId={buzzingSingleId}
      />

      <ImportCsvModal
        slug={slug}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={reload}
      />
    </div>
  );
}

export default function ProjectWorkspacePage() {
  return (
    <Suspense
      fallback={
        <LoadingScreen title="PROJECT HUB" subtitle="INITIALIZING WORKSPACE..." />
      }
    >
      <ProjectWorkspaceInner />
    </Suspense>
  );
}
