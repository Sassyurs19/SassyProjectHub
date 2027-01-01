"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Cpu,
  Plus,
  Sparkles,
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
  const [buzzingSlug, setBuzzingSlug] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const { deck, startBuzz, closeDeck, abortAndClose } = useCommandDeck();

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
    setBuzzingSlug(proj.slug);
    try {
      await startBuzz({
        slug: proj.slug,
        region: proj.default_region || "ASN",
        estimatedTotal: proj.pending_today || proj.total_accounts,
        title: `${proj.name} · Live Buzz`,
        onComplete: loadAll,
      });
    } finally {
      setBuzzingSlug(null);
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

  const checkinProjects = projects.filter(
    (p) =>
      p.adapter !== "titanx" &&
      p.slug !== "titanx" &&
      p.adapter !== "kin" &&
      p.slug !== "kin-id"
  );
  const kinProject = projects.find(
    (p) => p.adapter === "kin" || p.slug === "kin-id"
  );
  const activeCount = projects.filter(
    (p) => p.adapter !== "titanx" && p.slug !== "titanx"
  ).length;
  const totalScoreAll = checkinProjects.reduce((sum, p) => sum + p.total_score, 0);
  const totalAccountsCheckin = checkinProjects.reduce((sum, p) => sum + p.total_accounts, 0);
  const totalDoneCheckin = checkinProjects.reduce((sum, p) => sum + p.checked_in_today, 0);
  const totalPendingCheckin = Math.max(0, totalAccountsCheckin - totalDoneCheckin);
  const fourDRoadmap = nowMs > 0 ? getFourDLabsCountdownSummary(nowMs) : null;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-5xl space-y-5 px-4 pb-28 pt-8 sm:px-8 sm:pt-10">
        {/* Header matching Kin ID monochrome obsidian theme */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Projects
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
                {activeCount} Active
              </span>
            </div>
            <p className="mt-1 font-[family-name:var(--font-mono)] text-xs text-zinc-400">
              Manage workspaces · Encrypted key vaults · Automated daily runs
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

        {/* Monochrome KPI Row matching Kin ID */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard
            label="4DLabs Today"
            value={`${totalDoneCheckin}`}
            unit={`/ ${totalAccountsCheckin}`}
            sub={totalPendingCheckin === 0 ? "All wallets completed" : `${totalPendingCheckin} pending today`}
            icon={<CheckCircle2 className="h-3.5 w-3.5 text-zinc-400" />}
          />
          <KpiCard
            label="4DLabs Score"
            value={totalScoreAll.toLocaleString()}
            unit="pts"
            sub="Combined Prelude points"
            icon={<Sparkles className="h-3.5 w-3.5 text-zinc-400" />}
          />
          <KpiCard
            label="Kin Balance"
            value={Number(kinProject?.kin_balance || 0).toLocaleString(undefined, {
              maximumFractionDigits: 2,
            })}
            unit="KIN"
            sub={kinProject?.kin_linked ? "Session linked" : "Waiting for sync"}
            icon={<Zap className="h-3.5 w-3.5 text-zinc-400" />}
          />
          <KpiCard
            label="Kin Miner"
            value={
              !kinProject?.kin_linked
                ? "Unlinked"
                : kinProject.kin_is_mining
                  ? "Active"
                  : "Idle"
            }
            sub="Cycle: 6h · Auto-mint"
            icon={<Cpu className="h-3.5 w-3.5 text-zinc-400" />}
          />
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Project Cards Grid matching Kin ID matte obsidian cards */}
        <div className="grid gap-3.5 sm:grid-cols-2">
          {projects.map((proj) => {
            const pct =
              proj.total_accounts > 0
                ? Math.round((proj.checked_in_today / proj.total_accounts) * 100)
                : 0;
            const isTitanX = proj.adapter === "titanx" || proj.slug === "titanx";
            const isKin = proj.adapter === "kin" || proj.slug === "kin-id";
            const is4D = proj.adapter === "4dlabs";

            const statusLabel = isKin
              ? !proj.kin_linked
                ? "Not Linked"
                : proj.kin_is_mining
                  ? "Mining"
                  : "Idle"
              : isTitanX
                ? "Unavailable"
                : proj.total_accounts > 0 && !proj.pending_today
                  ? "Complete"
                  : "Active";

            const isPositive = statusLabel === "Mining" || statusLabel === "Complete";

            const badgeCls = isPositive
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : "border-zinc-700 bg-zinc-900 text-zinc-400";

            const dotCls = isPositive ? "bg-emerald-400" : "bg-zinc-500";

            return (
              <section
                key={proj.slug}
                aria-disabled={isTitanX || undefined}
                className={`flex flex-col justify-between rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5 transition ${
                  isTitanX ? "opacity-70" : "hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-black p-2">
                        <ProjectLogo
                          slug={proj.slug}
                          adapter={proj.adapter}
                          name={proj.name}
                        />
                      </div>
                      <div className="min-w-0">
                        <h2
                          className={`truncate text-lg font-semibold tracking-tight ${
                            isTitanX ? "text-zinc-300" : "text-white"
                          }`}
                        >
                          {proj.name}
                        </h2>
                        <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                          {proj.chain} ·{" "}
                          {isKin
                            ? "6h Auto-Mint"
                            : isTitanX
                              ? `${proj.logged_in_count || 0}/${proj.total_accounts} Sessions`
                              : proj.default_region}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider ${badgeCls}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${dotCls} ${
                          statusLabel === "Mining" ? "animate-pulse" : ""
                        }`}
                      />
                      {statusLabel}
                    </span>
                  </div>

                  <p className="mb-4 text-xs leading-relaxed text-zinc-400">
                    {proj.description || "Daily check-in and score tracker."}
                  </p>

                  {/* Inner matte status bar matching Kin ID sub-panels */}
                  <div className="rounded-xl border border-zinc-800/60 bg-black/60 p-3.5">
                    <div className="flex items-center justify-between gap-2 font-[family-name:var(--font-mono)] text-[11px] tabular-nums">
                      <span className="text-zinc-500">
                        {isKin ? "SESSION" : isTitanX ? "TRADED TODAY" : "CHECK-INS"}{" "}
                        <strong className="ml-1 font-semibold text-white">
                          {isKin
                            ? proj.kin_linked
                              ? "Linked"
                              : "Not linked"
                            : `${proj.checked_in_today} / ${proj.total_accounts}`}
                        </strong>
                      </span>
                      <span className="text-zinc-500">
                        {isKin ? "BAL" : isTitanX ? "VOL" : "SCORE"}{" "}
                        <strong className="ml-1 font-semibold text-white">
                          {isKin
                            ? `${Number(proj.kin_balance || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`
                            : isTitanX
                              ? `$${Number(proj.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                              : `${proj.total_score.toLocaleString()} pts`}
                        </strong>
                      </span>
                    </div>

                    <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-white transition-all duration-300"
                        style={{
                          width: `${
                            isKin
                              ? proj.kin_is_mining
                                ? 100
                                : proj.kin_linked
                                  ? 35
                                  : 0
                              : pct
                          }%`,
                        }}
                      />
                    </div>

                    {is4D && fourDRoadmap && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/60 pt-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
                        <span>
                          {fourDRoadmap.s1.ended
                            ? "SEASON 1 · DONE"
                            : `SEASON 1 · ${fourDRoadmap.s1.days}D LEFT`}
                        </span>
                        <span className="text-zinc-200">
                          {fourDRoadmap.token.ended
                            ? "$4D LAUNCH WINDOW"
                            : `$4D TGE · ${fourDRoadmap.token.days}D`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2.5">
                  {isTitanX ? (
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-zinc-800/70 bg-zinc-900/50 px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-medium text-zinc-500"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Unavailable
                    </button>
                  ) : (
                    <Link
                      href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                      prefetch={false}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950 px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-900 focus-visible:ring-2 focus-visible:ring-white"
                    >
                      Open Workspace
                      <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400" />
                    </Link>
                  )}

                  {is4D && (
                    <button
                      onClick={() => handleQuickBuzz(proj)}
                      disabled={buzzingSlug === proj.slug || proj.pending_today === 0}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 font-[family-name:var(--font-mono)] text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {buzzingSlug === proj.slug ? "Running..." : "Buzz"}
                    </button>
                  )}
                </div>
              </section>
            );
          })}

          {/* Add Next Project Card matching Kin ID obsidian theme */}
          <button
            onClick={() => setShowAddModal(true)}
            className="flex min-h-[220px] flex-col items-start justify-between rounded-2xl border border-dashed border-zinc-800/70 bg-[#050505]/55 p-5 text-left transition hover:border-zinc-700 hover:bg-[#050505]/85 focus-visible:ring-2 focus-visible:ring-white"
          >
            <div className="flex w-full items-center justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800/80 bg-black text-zinc-400">
                <Plus size={18} />
              </div>
              <ArrowUpRight className="text-zinc-600" size={16} />
            </div>
            <div className="mt-4">
              <h2 className="text-lg font-semibold tracking-tight text-white">
                Add Next Project
              </h2>
              <p className="mt-1 font-[family-name:var(--font-mono)] text-[11px] leading-relaxed text-zinc-500">
                Reuses existing Chrome profiles, socials &amp; wallet addresses automatically.
              </p>
            </div>
          </button>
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
