"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  ArrowUpRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Fuel,
  History,
  Percent,
  Plus,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Zap,
} from "lucide-react";

import { CommandDeckModal } from "@/components/CommandDeckModal";
import { getFourDLabsCountdownSummary } from "@/components/FourDLabsRoadmap";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProjectLogo } from "@/components/ProjectLogo";
import { useCommandDeck } from "@/components/useCommandDeck";
import {
  createProject,
  fetchMe,
  fetchProjects,
  getCachedData,
  getCachedMe,
  isActiveJoinedProject,
  ProjectSummary,
  UserProfile,
  warmDashboardData,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

export default function ProjectsHubPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [projects, setProjects] = useState<ProjectSummary[]>(() =>
    isFirebaseConfigured ? getCachedData<{ projects: ProjectSummary[] }>("projects")?.projects || [] : []
  );
  const [loading, setLoading] = useState(() =>
    isFirebaseConfigured ? !getCachedData<{ projects: ProjectSummary[] }>("projects") : true
  );
  const [error, setError] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const { deck, startBuzz, startVerify, closeDeck, abortAndClose } = useCommandDeck();

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadAll = useCallback(async () => {
    const [me, list] = await Promise.all([fetchMe(), fetchProjects()]);
    setUser(me);
    setProjects(list.projects);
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
      const cachedProj = getCachedData<{ projects: ProjectSummary[] }>("projects");
      if (cachedMe) setUser(cachedMe);
      if (cachedProj?.projects) {
        setProjects(cachedProj.projects);
        setLoading(false);
      }
      try {
        await loadAll();
        warmDashboardData();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load projects.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [loadAll, router]);

  async function handleQuickBuzz(proj: ProjectSummary) {
    setBusySlug(proj.slug);
    try {
      await startBuzz({
        slug: proj.slug,
        region: proj.default_region || "ASN",
        estimatedTotal: proj.pending_today || proj.total_accounts,
        title: `${proj.name} · Live Buzz`,
        onComplete: loadAll,
      });
    } finally {
      setBusySlug(null);
    }
  }

  async function handleQuickVerify(proj: ProjectSummary) {
    setBusySlug(proj.slug);
    try {
      await startVerify({
        slug: proj.slug,
        estimatedTotal: proj.total_accounts,
        title: `${proj.name} · Verify & Sync`,
        onComplete: loadAll,
      });
    } finally {
      setBusySlug(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen">
        <Navbar user={user} />
        <LoadingScreen />
      </div>
    );
  }

  // Display ONLY joined & working projects (hides unavailable / unlinked entries).
  const activeProjects = projects.filter(isActiveJoinedProject);
  const checkinProjects = activeProjects.filter(
    (p) => p.adapter !== "kin" && p.slug !== "kin-id"
  );
  const kinProject = activeProjects.find(
    (p) => p.adapter === "kin" || p.slug === "kin-id"
  );

  const totalAccounts = checkinProjects.reduce((sum, p) => sum + p.total_accounts, 0);
  const totalDone = checkinProjects.reduce((sum, p) => sum + p.checked_in_today, 0);
  const totalPending = Math.max(0, totalAccounts - totalDone);
  const totalScore = checkinProjects.reduce((sum, p) => sum + p.total_score, 0);
  const completionPct = totalAccounts > 0 ? Math.round((totalDone / totalAccounts) * 100) : 0;
  const fourDRoadmap = nowMs > 0 ? getFourDLabsCountdownSummary(nowMs) : null;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-5xl space-y-6 px-4 pb-28 pt-8 sm:px-8 sm:pt-10">
        {/* Clean Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Projects
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {activeProjects.length} Active
              </span>
            </div>
            <p className="mt-1 font-[family-name:var(--font-mono)] text-xs text-zinc-400">
              Active joined workspaces · Live wallet counts &amp; automated check-ins
            </p>
          </div>

          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-zinc-800/80 bg-[#050505]/95 px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-900 focus-visible:ring-2 focus-visible:ring-white"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Project
          </button>
        </header>

        {/* Accurate Recounts from Working Joined Projects Only */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard
            label="Checked In Today"
            value={`${totalDone}`}
            unit={`/ ${totalAccounts}`}
            sub={totalPending === 0 ? "All wallets completed" : `${totalPending} pending today`}
            icon={<CheckCircle2 className="h-3.5 w-3.5 text-zinc-400" />}
          />
          <KpiCard
            label="Verified Score"
            value={totalScore.toLocaleString()}
            unit="pts"
            sub={`Across ${totalAccounts} wallet${totalAccounts === 1 ? "" : "s"}`}
            icon={<Sparkles className="h-3.5 w-3.5 text-zinc-400" />}
          />
          <KpiCard
            label="Completion"
            value={`${completionPct}%`}
            sub={totalPending === 0 ? "Ready for next UTC cycle" : `${totalPending} awaiting Buzz`}
            icon={<Percent className="h-3.5 w-3.5 text-zinc-400" />}
          />
          {kinProject ? (
            <KpiCard
              label="Kin Balance"
              value={Number(kinProject.kin_balance || 0).toLocaleString(undefined, {
                maximumFractionDigits: 2,
              })}
              unit="KIN"
              sub={kinProject.kin_is_mining ? "Auto-miner active" : "Auto-miner idle"}
              icon={<Zap className="h-3.5 w-3.5 text-zinc-400" />}
            />
          ) : (
            <KpiCard
              label="TGE Window"
              value={
                fourDRoadmap
                  ? fourDRoadmap.token.ended
                    ? "Live"
                    : `${fourDRoadmap.token.days}d`
                  : "—"
              }
              sub={
                fourDRoadmap
                  ? fourDRoadmap.s1.ended
                    ? "Season 1 Complete · $4D Launch"
                    : `Season 1 · ${fourDRoadmap.s1.days}d left`
                  : "4DLabs Roadmap"
              }
              icon={<CalendarClock className="h-3.5 w-3.5 text-zinc-400" />}
            />
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Active Joined Workspaces */}
        <div
          className={`grid gap-4 ${
            activeProjects.length > 1 ? "lg:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {activeProjects.map((proj) => {
            const pct =
              proj.total_accounts > 0
                ? Math.round((proj.checked_in_today / proj.total_accounts) * 100)
                : 0;
            const isKin = proj.adapter === "kin" || proj.slug === "kin-id";
            const is4D = proj.adapter === "4dlabs";
            const isComplete = !isKin && proj.total_accounts > 0 && !proj.pending_today;

            const statusLabel = isKin
              ? proj.kin_is_mining
                ? "Mining"
                : "Linked · Idle"
              : isComplete
                ? "Complete"
                : `${proj.pending_today} Pending`;

            const isPositive = isComplete || (isKin && proj.kin_is_mining);
            const badgeCls = isPositive
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : "border-sky-500/30 bg-sky-500/10 text-sky-300";
            const dotCls = isPositive ? "bg-emerald-400" : "bg-sky-400";

            return (
              <section
                key={proj.slug}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-6 transition hover:border-zinc-700"
              >
                <div>
                  {/* Card Top Bar */}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-black p-2.5">
                        <ProjectLogo
                          slug={proj.slug}
                          adapter={proj.adapter}
                          name={proj.name}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="text-xl font-semibold tracking-tight text-white">
                            {proj.name}
                          </h2>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider ${badgeCls}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${dotCls} ${
                                isKin && proj.kin_is_mining ? "animate-pulse" : ""
                              }`}
                            />
                            {statusLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                          {proj.chain} · {isKin ? "6h Auto-Mint" : `Region ${proj.default_region}`} ·{" "}
                          {proj.description || "Verified daily workspace"}
                        </div>
                      </div>
                    </div>

                    {/* Primary Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      {is4D && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleQuickVerify(proj)}
                            disabled={busySlug === proj.slug || proj.total_accounts === 0}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800/80 bg-black px-3.5 py-2 font-[family-name:var(--font-mono)] text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickBuzz(proj)}
                            disabled={busySlug === proj.slug || proj.pending_today === 0}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            <Zap className="h-3.5 w-3.5" />
                            {busySlug === proj.slug ? "Running..." : "Buzz"}
                          </button>
                        </>
                      )}
                      <Link
                        href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950 px-3.5 py-2 font-[family-name:var(--font-mono)] text-xs font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-900 focus-visible:ring-2 focus-visible:ring-white"
                      >
                        Open Workspace
                        <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400" />
                      </Link>
                    </div>
                  </div>

                  {/* Clean Inset Telemetry Panel */}
                  <div className="mt-5 rounded-xl border border-zinc-800/60 bg-black/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-[family-name:var(--font-mono)] text-xs tabular-nums">
                      <span className="text-zinc-500">
                        {isKin ? "SESSION" : "DAILY PROGRESS"}{" "}
                        <strong className="ml-1.5 font-semibold text-white">
                          {isKin
                            ? "Linked"
                            : `${proj.checked_in_today} / ${proj.total_accounts} (${pct}%)`}
                        </strong>
                      </span>
                      <span className="text-zinc-500">
                        {isKin ? "BALANCE" : "TOTAL SCORE"}{" "}
                        <strong className="ml-1.5 font-semibold text-white">
                          {isKin
                            ? `${Number(proj.kin_balance || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`
                            : `${proj.total_score.toLocaleString()} pts`}
                        </strong>
                      </span>
                    </div>

                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-white transition-all duration-300"
                        style={{
                          width: `${isKin ? (proj.kin_is_mining ? 100 : 40) : pct}%`,
                        }}
                      />
                    </div>

                    {is4D && fourDRoadmap && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/60 pt-2.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
                        <span>
                          {fourDRoadmap.s1.ended
                            ? "SEASON 1 · CONCLUDED"
                            : `SEASON 1 · ${fourDRoadmap.s1.days}D REMAINING`}
                        </span>
                        <span className="text-zinc-200">
                          {fourDRoadmap.token.ended
                            ? "$4D TOKEN LAUNCH WINDOW"
                            : `$4D TOKEN LAUNCH · IN ${fourDRoadmap.token.days} DAYS`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Proper Direct Routes Strip */}
                {!isKin && (
                  <div className="mt-4 flex flex-wrap items-center gap-2 font-[family-name:var(--font-mono)] text-[11px]">
                    <Link
                      href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/70 bg-black/50 px-3 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                    >
                      <Users className="h-3 w-3 text-zinc-400" />
                      {proj.total_accounts} Wallets
                    </Link>
                    <Link
                      href="/analysis"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/70 bg-black/50 px-3 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                    >
                      <BarChart3 className="h-3 w-3 text-zinc-400" />
                      Analytics &amp; Trophies
                    </Link>
                    <Link
                      href={`/history?project=${encodeURIComponent(proj.slug)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/70 bg-black/50 px-3 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                    >
                      <History className="h-3 w-3 text-zinc-400" />
                      UTC History
                    </Link>
                    <Link
                      href="/more/gas-distributor"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/70 bg-black/50 px-3 py-1.5 text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                    >
                      <Fuel className="h-3 w-3 text-zinc-400" />
                      Gas Distributor
                    </Link>
                  </div>
                )}
              </section>
            );
          })}

          {!activeProjects.length && (
            <div className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-10 text-center">
              <p className="text-sm text-zinc-400">No active joined projects yet.</p>
              <button
                onClick={() => setShowAddModal(true)}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-semibold text-black hover:bg-zinc-200"
              >
                <Plus className="h-3.5 w-3.5" /> Add First Project
              </button>
            </div>
          )}
        </div>
      </main>

      {showAddModal && (
        <AddProjectModal
          onClose={() => setShowAddModal(false)}
          onCreated={async () => {
            setShowAddModal(false);
            await loadAll();
          }}
        />
      )}

      <CommandDeckModal
        state={deck}
        onClose={closeDeck}
        onAbortAndClose={abortAndClose}
        actionHref="/project?slug=4dlabs"
        actionLabel="Open Workspace"
      />
    </div>
  );
}

function KpiCard({
  label,
  value,
  unit,
  sub,
  icon,
}: {
  label: string;
  value: string;
  unit?: string;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5">
      <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 truncate font-[family-name:var(--font-mono)] text-2xl font-bold text-white tabular-nums">
        {value}
        {unit && <span className="ml-1.5 text-xs font-medium text-zinc-500">{unit}</span>}
      </div>
      <div className="mt-1 truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
        {sub}
      </div>
    </div>
  );
}

function AddProjectModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [chain, setChain] = useState("BSC Mainnet");
  const [description, setDescription] = useState("");
  const [contractAddress, setContractAddress] = useState("");
  const [points, setPoints] = useState(5);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      await createProject({
        name,
        description,
        chain,
        contract_address: contractAddress,
        adapter: "custom",
        default_region: "ASN",
        points_per_checkin: points,
      });
      await onCreated();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Failed to create project.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800/70 bg-[#050505] p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Add New Project</h3>
          <button onClick={onClose} className="text-zinc-400 transition hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
              Project Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sahara AI / Somnia"
              className="w-full rounded-xl border border-zinc-800/80 bg-black px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                Chain
              </label>
              <input
                value={chain}
                onChange={(e) => setChain(e.target.value)}
                className="w-full rounded-xl border border-zinc-800/80 bg-black px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                Score / Check-in
              </label>
              <input
                type="number"
                min={1}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full rounded-xl border border-zinc-800/80 bg-black px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
              Contract Address (Optional)
            </label>
            <input
              value={contractAddress}
              onChange={(e) => setContractAddress(e.target.value)}
              placeholder="0x..."
              className="w-full rounded-xl border border-zinc-800/80 bg-black px-3.5 py-2.5 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes or check-in schedule..."
              className="w-full rounded-xl border border-zinc-800/80 bg-black px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
            />
          </div>

          {err && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {err}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-800/80 px-4 py-2 font-[family-name:var(--font-mono)] text-xs text-zinc-300 transition hover:border-zinc-600 hover:bg-zinc-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-white px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create Project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
