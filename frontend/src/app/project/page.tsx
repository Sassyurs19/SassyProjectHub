"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  ArrowLeft,
  ExternalLink,
  Plus,
  Search,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";

import { ImportCsvModal } from "@/components/ImportCsvModal";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProfileDrawer } from "@/components/ProfileDrawer";
import {
  AccountRow,
  fetchMe,
  fetchWorkspace,
  streamBuzz,
  streamVerifyProject,
  UserProfile,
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

  const [user, setUser] = useState<UserProfile | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "done" | "missing_key">("all");
  const [sortBy, setSortBy] = useState<"name" | "points">("name");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);

  // Buzz & Verify state
  const [region, setRegion] = useState("ASN");
  const [buzzingAll, setBuzzingAll] = useState(false);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [buzzingSingleId, setBuzzingSingleId] = useState<string | null>(null);
  const [buzzProgress, setBuzzProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [buzzLogs, setBuzzLogs] = useState<string[]>([]);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [buzzLogs]);

  const reload = useCallback(async () => {
    const [me, ws] = await Promise.all([fetchMe(), fetchWorkspace(slug)]);
    setUser(me);
    setWorkspace(ws);
    if (ws.project?.default_region) {
      setRegion(ws.project.default_region);
    }
  }, [slug]);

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
    const list = [...(workspace?.accounts || [])];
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
      if (filter === "pending" && a.checked_in_today) return false;
      if (filter === "done" && !a.checked_in_today) return false;
      if (filter === "missing_key" && a.has_private_key) return false;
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
  }, [accounts, filter, search]);

  const readyToBuzzCount = accounts.filter(
    (a) => !a.checked_in_today && a.has_private_key && Boolean(a.metamask_address)
  ).length;
  const unreadyCount = accounts.filter(
    (a) => !a.has_private_key || !Boolean(a.metamask_address)
  ).length;
  const missingKeyCount = accounts.filter((a) => !a.has_private_key).length;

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
    const selectedList = selectedOnly ? Array.from(checkedIds) : null;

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
            setBuzzProgress({ current: ev.index || 0, total: ev.total || 0 });
          } else if (ev.type === "result") {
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
            setBuzzProgress({ current: ev.index || 0, total: ev.total || 0 });
          } else if (ev.type === "result") {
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
              `✓ Verify complete -> Done Today: ${ev.done_today} | Pending Buzz: ${ev.pending_today} | Missing 0x/Key: ${ev.unready}`,
            ]);
          } else if (ev.type === "error") {
            setBuzzLogs((prev) => [...prev, `! Error: ${ev.detail}`]);
          }
        }
      );
      await reload();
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
    return <LoadingScreen title="SASSYPROJECT HUB" subtitle={`LOADING ${slug.toUpperCase()}...`} />;
  }

  const project = workspace?.project;
  const pct =
    buzzProgress.total > 0
      ? Math.min(100, Math.round((buzzProgress.current / buzzProgress.total) * 100))
      : 0;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl px-4 pt-5 pb-24 sm:px-6 md:py-6">
        {/* Clean Single Header + Primary Buzz Actions */}
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/projects"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800/60 bg-white/[0.03] text-zinc-400 transition hover:border-zinc-800/60 hover:text-white"
              title="Back to Projects"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            {slug === "4dlabs" && (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800/60 bg-black p-1.5">
                <img
                  src="/4dlabs-logo.png"
                  alt={project?.name || "4DLabs"}
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold tracking-tight text-white">
                  {project?.name || slug}
                </h1>
                {project && (
                  <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                    {project.chain}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <button
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800/60 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-800/60 hover:bg-zinc-900/80"
            >
              <Plus className="h-3.5 w-3.5" />
              Import / Add
            </button>

            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              disabled={buzzingAll || verifyingAll}
              className="rounded-lg border border-zinc-800/60 bg-black/80 px-2.5 py-2 font-[family-name:var(--font-mono)] text-xs text-zinc-200 focus:border-zinc-800/60 focus:outline-none"
            >
              {REGIONS.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.label}
                </option>
              ))}
            </select>

            {project?.adapter === "4dlabs" && (
              <button
                onClick={() => runVerify(checkedIds.size > 0)}
                disabled={buzzingAll || verifyingAll || accounts.length === 0}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800/60 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-white transition hover:border-zinc-800/60 hover:bg-zinc-900/80 disabled:cursor-not-allowed disabled:opacity-35 sm:col-span-1"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {verifyingAll
                  ? `Verifying (${buzzProgress.current}/${buzzProgress.total})`
                  : checkedIds.size > 0
                  ? `Verify Selected (${checkedIds.size})`
                  : "Verify 4DLabs"}
              </button>
            )}

            {checkedIds.size > 0 && (
              <button
                onClick={() => runBuzz({ selectedOnly: true })}
                disabled={buzzingAll || verifyingAll}
                className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800/60 bg-zinc-900/60 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40 sm:col-span-1"
              >
                <Zap className="h-3.5 w-3.5" />
                Buzz Selected ({checkedIds.size})
              </button>
            )}

            <button
              onClick={() => runBuzz({})}
              disabled={buzzingAll || verifyingAll || !project || readyToBuzzCount === 0}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35 sm:col-span-1"
            >
              <Zap className="h-3.5 w-3.5" />
              {buzzingAll
                ? `Buzzing (${buzzProgress.current}/${buzzProgress.total})`
                : readyToBuzzCount > 0
                ? `Buzz Ready (${readyToBuzzCount})`
                : project?.pending_today
                ? "Need 0x + Key"
                : "All Done Today"}
            </button>
          </div>
        </div>

        {/* Compact Unified Metrics Strip */}
        {project && (
          <div className="mb-5 grid grid-cols-2 gap-[1px] overflow-hidden rounded-xl border border-zinc-800/60 bg-zinc-900/60 backdrop-blur-sm sm:grid-cols-4">
            <MetricCell
              label="Profiles"
              value={String(project.total_accounts)}
              hint="In project"
            />
            <MetricCell
              label="Checked In Today"
              value={`${project.checked_in_today} / ${project.total_accounts}`}
              hint={project.pending_today > 0 ? `${project.pending_today} pending` : "Complete"}
            />
            <MetricCell
              label="Total Score"
              value={`${project.total_score} pts`}
              hint={`+${project.points_per_checkin} / Buzz`}
            />
            <MetricCell
              label="Buzz Ready (0x + Key)"
              value={`${readyToBuzzCount}`}
              hint={
                unreadyCount > 0
                  ? `${unreadyCount} need 0x or key`
                  : "All paired"
              }
            />
          </div>
        )}

        {/* Buzz Screen (Always Visible, Scrolling Non-Clickable Logs) */}
        <section className="mb-5 rounded-2xl bg-[#070708]/90 p-4 backdrop-blur-sm">
          <div className="mb-2.5 flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
            <span className="inline-flex items-center gap-2 text-zinc-200">
              <span
                className={`h-2 w-2 rounded-full ${
                  buzzingAll || verifyingAll
                    ? "animate-pulse bg-emerald-400"
                    : buzzLogs.length > 0
                    ? "bg-emerald-400"
                    : "bg-zinc-500"
                }`}
              />
              <Terminal className="h-3.5 w-3.5 text-zinc-300" />
              <span className="font-semibold tracking-wider text-white">BUZZ SCREEN</span>
              <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-400">
                {buzzingAll
                  ? "BUZZING"
                  : verifyingAll
                  ? "VERIFYING"
                  : buzzLogs.length > 0
                  ? "LOGGED"
                  : "STANDBY"}
              </span>
            </span>
            <div className="flex items-center gap-3">
              <span>{buzzingAll || verifyingAll ? `${pct}%` : `${region}`}</span>
              {!buzzingAll && !verifyingAll && buzzLogs.length > 0 && (
                <button
                  onClick={() => setBuzzLogs([])}
                  className="text-zinc-500 transition hover:text-zinc-200"
                >
                  CLEAR
                </button>
              )}
            </div>
          </div>

          <div className="mb-2.5 h-1 overflow-hidden rounded-full bg-zinc-900">
            <div
              className="h-full rounded-full bg-zinc-300 transition-all duration-300"
              style={{ width: `${buzzingAll || verifyingAll ? pct : buzzLogs.length > 0 ? 100 : 0}%` }}
            />
          </div>

          <div
            ref={logContainerRef}
            className="sassy-scroll h-36 overflow-y-auto rounded-xl bg-black/80 p-3 font-[family-name:var(--font-mono)] text-[11px] leading-relaxed"
          >
            <div className="pointer-events-none select-none space-y-1 text-zinc-300">
              {buzzLogs.length === 0 ? (
                <>
                  <div className="text-zinc-400">
                    [SYSTEM] Buzz Screen online · Region: {region} · 4DLabs Duplicate Guard: ACTIVE
                  </div>
                  <div className="text-zinc-500">
                    [STATUS] Ready (0x + Key): {readyToBuzzCount} · Done today:{" "}
                    {project?.checked_in_today || 0}/{project?.total_accounts || 0} · Missing
                    0x/Key: {unreadyCount}
                  </div>
                  <div className="text-zinc-500">
                    [GUIDE] Logs stream here live during Verify 4DLabs and Buzz execution.
                  </div>
                </>
              ) : (
                buzzLogs.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.includes("FAILED") || line.startsWith("!")
                        ? "text-rose-300"
                        : line.includes("SUCCESS") || line.includes("DONE TODAY") || line.startsWith("✓")
                        ? "text-emerald-300"
                        : line.includes("SKIPPED")
                        ? "text-zinc-400"
                        : "text-zinc-200"
                    }
                  >
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {error && (
          <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Unified Profiles Card (Integrated Toolbar + Boxed Scrollable Table) */}
        <section className="overflow-hidden rounded-2xl border border-zinc-800/60 bg-[#050505]/85 backdrop-blur-sm">
          {/* Integrated Filter & Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/60 px-4 py-3">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ["all", `All (${accounts.length})`],
                  ["pending", `Pending (${accounts.filter((a) => !a.checked_in_today).length})`],
                  ["done", `Done (${accounts.filter((a) => a.checked_in_today).length})`],
                  ["missing_key", `Missing Key (${missingKeyCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setFilter(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    filter === key
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="flex shrink-0 items-center rounded-lg bg-black/70 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSortBy("name")}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    sortBy === "name" ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  A–Z
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy("points")}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    sortBy === "points" ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  Leaderboard
                </button>
              </div>
              <div className="relative flex-1 sm:w-56">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter profiles, email, 0x..."
                  className="w-full rounded-lg border border-zinc-800/60 bg-black/70 py-1.5 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {filteredAccounts.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm text-white">No matching profiles.</p>
              <p className="mt-1 text-xs text-zinc-500">
                Click <strong>Import / Add</strong> above to upload CSVs or create a profile
                manually.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Boxed Scrollable List */}
              <div className="md:hidden">
                <div className="flex items-center justify-between border-b border-zinc-800/60 bg-[#080808] px-4 py-2 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                  <label className="inline-flex items-center gap-2 text-zinc-400">
                    <input
                      type="checkbox"
                      checked={
                        filteredAccounts.length > 0 &&
                        filteredAccounts.every((a) => checkedIds.has(a.id))
                      }
                      onChange={toggleAllVisible}
                      className="h-3.5 w-3.5 rounded border-zinc-800/60 bg-black accent-white"
                    />
                    Select All ({filteredAccounts.length})
                  </label>
                  <span>Tap row for vault</span>
                </div>

                <div className="sassy-scroll max-h-[460px] divide-y divide-zinc-900/80 overflow-y-auto">
                  {filteredAccounts.map((acct) => (
                    <div
                      key={acct.id}
                      onClick={() => setSelectedId(acct.id)}
                      className="flex cursor-pointer items-start gap-3 px-4 py-3 active:bg-zinc-900/80"
                    >
                      <div
                        className="pt-0.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckbox(acct.id);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checkedIds.has(acct.id)}
                          onChange={() => {}}
                          className="h-4 w-4 rounded border-zinc-800/60 bg-black accent-white"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate">
                            <span className="text-sm font-semibold text-white">
                              {acct.profile_name}
                            </span>
                            {acct.chrome_dir && (
                              <span className="ml-1.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                                {acct.chrome_dir}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-right font-[family-name:var(--font-mono)] text-xs font-semibold text-white">
                            <span>{acct.total_score} pts</span>
                            <span className="ml-1.5 text-[10px] font-normal text-zinc-500">
                              {acct.streak}d
                            </span>
                            {acct.website_rank && acct.website_rank > 0 ? (
                              <span className="ml-1.5 text-[10px] font-normal text-zinc-400">
                                #{acct.website_rank}
                              </span>
                            ) : null}
                          </span>
                        </div>

                        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {acct.email || shortAddr(acct.metamask_address) || "No email / wallet"}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-3 font-[family-name:var(--font-mono)] text-[10px]">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                acct.checked_in_today
                                  ? "bg-emerald-400"
                                  : acct.last_status === "Failed"
                                  ? "bg-rose-400"
                                  : "bg-zinc-500"
                              }`}
                            />
                            <span
                              className={
                                acct.checked_in_today
                                  ? "text-emerald-300"
                                  : acct.last_status === "Failed"
                                  ? "text-rose-300"
                                  : "text-zinc-400"
                              }
                            >
                              {acct.checked_in_today
                                ? "Done"
                                : acct.last_status === "Failed"
                                ? "Failed"
                                : "Pending"}
                            </span>
                          </span>

                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                acct.has_private_key ? "bg-emerald-400" : "bg-amber-400"
                              }`}
                            />
                            <span
                              className={
                                acct.has_private_key ? "text-emerald-300" : "text-zinc-400"
                              }
                            >
                              {acct.has_private_key ? "Key Saved" : "Missing Key"}
                            </span>
                          </span>

                          {acct.metamask_address && (
                            <span className="text-zinc-500">
                              {shortAddr(acct.metamask_address)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Desktop Boxed Scrollable Table */}
              <div className="sassy-scroll hidden max-h-[500px] overflow-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-zinc-800/60 bg-[#080808] font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="w-10 px-4 py-2.5">
                        <input
                          type="checkbox"
                          checked={
                            filteredAccounts.length > 0 &&
                            filteredAccounts.every((a) => checkedIds.has(a.id))
                          }
                          onChange={toggleAllVisible}
                          className="h-3.5 w-3.5 rounded border-zinc-800/60 bg-black accent-white"
                        />
                      </th>
                      <th className="px-4 py-2.5">Profile</th>
                      <th className="px-4 py-2.5">Email</th>
                      <th className="px-4 py-2.5">Socials</th>
                      <th className="px-4 py-2.5">Wallets</th>
                      <th className="px-4 py-2.5">Key</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900/80">
                    {filteredAccounts.map((acct) => (
                      <tr
                        key={acct.id}
                        onClick={() => setSelectedId(acct.id)}
                        className="cursor-pointer transition hover:bg-zinc-900/80"
                      >
                        <td
                          className="px-4 py-2.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCheckbox(acct.id);
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checkedIds.has(acct.id)}
                            onChange={() => {}}
                            className="h-3.5 w-3.5 rounded border-zinc-800/60 bg-black accent-white"
                          />
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="font-medium text-white">{acct.profile_name}</span>
                          {acct.chrome_dir && (
                            <span className="ml-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                              {acct.chrome_dir}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-400">
                          {acct.email || "—"}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-400">
                          {acct.discord_name || acct.twitter_name ? (
                            <span className="text-[11px]">
                              {[acct.discord_name, acct.twitter_name].filter(Boolean).join(" · ")}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300">
                          {acct.metamask_address || acct.phantom_address ? (
                            <span>
                              {acct.metamask_address ? shortAddr(acct.metamask_address) : ""}
                              {acct.metamask_address && acct.phantom_address ? " · " : ""}
                              {acct.phantom_address ? shortAddr(acct.phantom_address) : ""}
                            </span>
                          ) : (
                            <span className="text-zinc-500">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                acct.has_private_key ? "bg-emerald-400" : "bg-amber-400"
                              }`}
                            />
                            <span
                              className={
                                acct.has_private_key ? "text-emerald-300" : "text-zinc-400"
                              }
                            >
                              {acct.has_private_key ? "Saved" : "Missing"}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px]">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                acct.checked_in_today
                                  ? "bg-emerald-400"
                                  : acct.last_status === "Failed"
                                  ? "bg-rose-400"
                                  : "bg-zinc-500"
                              }`}
                            />
                            <span
                              className={
                                acct.checked_in_today
                                  ? "text-emerald-300"
                                  : acct.last_status === "Failed"
                                  ? "text-rose-300"
                                  : "text-zinc-400"
                              }
                            >
                              {acct.checked_in_today
                                ? "Done"
                                : acct.last_status === "Failed"
                                ? "Failed"
                                : "Pending"}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-[family-name:var(--font-mono)] whitespace-nowrap">
                          <div className="font-semibold text-white">
                            {acct.total_score}{" "}
                            <span className="text-[10px] font-normal text-zinc-500">pts · {acct.streak}d</span>
                          </div>
                          {acct.checkin_score !== null && acct.checkin_score !== undefined && (
                            <div className="text-[10px] text-zinc-500">
                              CI {acct.checkin_score}
                              {acct.website_rank && acct.website_rank > 0
                                ? ` · #${acct.website_rank}`
                                : ""}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Compact Recent History */}
        {workspace && workspace.history.length > 0 && (
          <section className="mt-6">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="font-[family-name:var(--font-mono)] text-[11px] uppercase tracking-wider text-zinc-400">
                Recent Buzz Activity
              </h2>
              <Link
                href="/history"
                className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400 hover:text-white"
              >
                Full History →
              </Link>
            </div>
            <div className="overflow-hidden rounded-xl border border-zinc-800/60 bg-[#050505]/85 backdrop-blur-sm">
              {/* Mobile Compact Activity Rows */}
              <div className="sassy-scroll max-h-60 divide-y divide-zinc-900/80 overflow-y-auto md:hidden">
                {workspace.history.slice(0, 12).map((h) => (
                  <div key={h.id} className="px-4 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white">{h.profile_name}</span>
                      <span
                        className={`font-[family-name:var(--font-mono)] text-[10px] font-semibold ${
                          h.status === "Success" ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {h.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                      <span>
                        {h.region} · {h.timestamp.replace("T", " ").slice(0, 16)}
                      </span>
                      {h.tx_hash ? (
                        <a
                          href={`https://bscscan.com/tx/${h.tx_hash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-zinc-300 underline decoration-zinc-600 hover:text-white"
                        >
                          {shortAddr(h.tx_hash)} <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="truncate text-rose-300">{h.error || "—"}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Activity Table */}
              <div className="sassy-scroll hidden max-h-52 overflow-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-zinc-800/60 bg-[#080808] font-[family-name:var(--font-mono)] text-[10px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-4 py-2">Time (UTC)</th>
                      <th className="px-4 py-2">Profile</th>
                      <th className="px-4 py-2">Region</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Tx / Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900/80">
                    {workspace.history.slice(0, 12).map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-2 font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                          {h.timestamp.replace("T", " ").slice(0, 19)}
                        </td>
                        <td className="px-4 py-2 font-medium text-white">{h.profile_name}</td>
                        <td className="px-4 py-2 font-[family-name:var(--font-mono)] text-zinc-400">
                          {h.region}
                        </td>
                        <td className="px-4 py-2">
                          <span
                            className={
                              h.status === "Success" ? "text-emerald-400" : "text-rose-400"
                            }
                          >
                            {h.status}
                          </span>
                        </td>
                        <td className="px-4 py-2">
                          {h.tx_hash ? (
                            <a
                              href={`https://bscscan.com/tx/${h.tx_hash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300 underline decoration-zinc-600 hover:text-white"
                            >
                              {shortAddr(h.tx_hash)} <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-zinc-500">{h.error || "—"}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </main>

      <ProfileDrawer
        account={selectedAccount}
        projectName={project?.name || slug}
        onClose={() => setSelectedId(null)}
        onSaved={reload}
        onBuzzSingle={(pid) => runBuzz({ singleId: pid })}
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
        <LoadingScreen title="SASSYPROJECT HUB" subtitle="INITIALIZING WORKSPACE..." />
      }
    >
      <ProjectWorkspaceInner />
    </Suspense>
  );
}

function MetricCell({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="bg-[#050505]/95 px-4 py-3">
      <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-1.5 sm:gap-2">
        <span className="text-base font-bold text-white sm:text-lg">{value}</span>
        <span className="text-[11px] text-zinc-500">{hint}</span>
      </div>
    </div>
  );
}
