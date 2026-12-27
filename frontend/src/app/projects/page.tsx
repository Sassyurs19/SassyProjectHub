"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Coins,
  Cpu,
  Plus,
  Sparkles,
  X,
  Zap,
} from "lucide-react";

import { getFourDLabsCountdownSummary } from "@/components/FourDLabsRoadmap";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProjectLogo } from "@/components/ProjectLogo";
import {
  createProject,
  fetchMe,
  fetchProjects,
  getCachedData,
  getCachedMe,
  ProjectSummary,
  streamBuzz,
  UserProfile,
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
  const [buzzStatus, setBuzzStatus] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);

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
      try {
        await loadAll();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load projects.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [loadAll, router]);

  async function handleQuickBuzz(slug: string) {
    setBuzzingSlug(slug);
    setBuzzStatus("Connecting to Buzz engine...");
    try {
      await streamBuzz(slug, {}, (ev) => {
        if (ev.type === "progress") {
          setBuzzStatus(`Buzzing ${ev.profile_name} (${ev.index}/${ev.total})...`);
        } else if (ev.type === "done") {
          setBuzzStatus(
            `Finished ${slug}: ${ev.success} Success · ${ev.skipped} Skipped · ${ev.failed} Failed`
          );
        } else if (ev.type === "error") {
          setBuzzStatus(`Error: ${ev.detail}`);
        }
      });
      await loadAll();
    } catch (err) {
      setBuzzStatus(err instanceof Error ? err.message : "Buzz failed.");
    } finally {
      setBuzzingSlug(null);
    }
  }

  if (loading) {
    return <LoadingScreen title="PROJECT HUB" subtitle="LOADING PROJECTS..." />;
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
  const totalScoreAll = checkinProjects.reduce((sum, p) => sum + p.total_score, 0);
  const totalAccountsCheckin = checkinProjects.reduce((sum, p) => sum + p.total_accounts, 0);
  const totalDoneCheckin = checkinProjects.reduce((sum, p) => sum + p.checked_in_today, 0);
  const fourDRoadmap = nowMs > 0 ? getFourDLabsCountdownSummary(nowMs) : null;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-8 sm:px-8 sm:pt-12">
        {/* Clean Header matching /more */}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-white">Projects</h1>
            <p className="mt-1.5 text-sm text-zinc-400">
              Manage workspaces, profiles, and automated daily runs.
            </p>
          </div>

          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200 focus-visible:ring-2 focus-visible:ring-white"
          >
            <Plus className="h-4 w-4" />
            Add Project
          </button>
        </div>

        {/* Clean Spacious Overview Cards */}
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            icon={<CheckCircle2 size={18} />}
            iconTone="bg-emerald-400/10 text-emerald-300"
            label="4DLabs Today"
            value={`${totalDoneCheckin} / ${totalAccountsCheckin}`}
          />
          <StatCard
            icon={<Sparkles size={18} />}
            iconTone="bg-amber-400/10 text-amber-300"
            label="4DLabs Score"
            value={`${totalScoreAll.toLocaleString()} pts`}
          />
          <StatCard
            icon={<Coins size={18} />}
            iconTone="bg-sky-400/10 text-sky-300"
            label="Kin Balance"
            value={`${Number(kinProject?.kin_balance || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`}
          />
          <StatCard
            icon={<Cpu size={18} />}
            iconTone="bg-violet-400/10 text-violet-300"
            label="Kin Miner"
            value={
              !kinProject?.kin_linked
                ? "Unlinked"
                : kinProject.kin_is_mining
                  ? "Active"
                  : "Idle"
            }
          />
        </div>

        {buzzStatus && (
          <div className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/90 px-5 py-3.5 text-sm text-zinc-100 backdrop-blur-sm">
            <span className="min-w-0 truncate">{buzzStatus}</span>
            {!buzzingSlug && (
              <button
                onClick={() => setBuzzStatus(null)}
                className="shrink-0 text-xs text-zinc-400 transition hover:text-white"
              >
                Clear
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="mb-6 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-5 py-3.5 text-sm text-rose-300">
            {error}
          </div>
        )}

        {/* Balanced /more-style 2-Column Project Cards */}
        <div className="grid gap-4 sm:grid-cols-2">
          {projects.map((proj) => {
            const pct =
              proj.total_accounts > 0
                ? Math.round((proj.checked_in_today / proj.total_accounts) * 100)
                : 0;
            const isTitanX = proj.adapter === "titanx" || proj.slug === "titanx";
            const isKin = proj.adapter === "kin" || proj.slug === "kin-id";
            const is4D = proj.adapter === "4dlabs";

            const badge = isKin ? (
              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  !proj.kin_linked
                    ? "bg-zinc-800 text-zinc-300"
                    : proj.kin_is_mining
                      ? "bg-emerald-400/10 text-emerald-300"
                      : "bg-amber-400/10 text-amber-300"
                }`}
              >
                {!proj.kin_linked ? "Setup needed" : proj.kin_is_mining ? "Mining" : "Idle"}
              </span>
            ) : isTitanX ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800 px-3 py-1 text-xs font-medium text-zinc-400">
                <Ban className="h-3 w-3" />
                Unavailable
              </span>
            ) : proj.total_accounts > 0 && !proj.pending_today ? (
              <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-300">
                Complete
              </span>
            ) : (
              <ArrowUpRight
                className="text-zinc-500 transition group-hover:text-white"
                size={20}
              />
            );

            const logoBg = isKin
              ? "bg-sky-400/10"
              : is4D
                ? "bg-emerald-400/10"
                : isTitanX
                  ? "bg-zinc-900"
                  : "bg-violet-400/10";

            return (
              <section
                key={proj.slug}
                aria-disabled={isTitanX || undefined}
                className={`group flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-950/90 p-6 backdrop-blur-sm transition ${
                  isTitanX
                    ? "opacity-75"
                    : "hover:border-zinc-600 hover:bg-zinc-900/75"
                }`}
              >
                <div>
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl p-2.5 ${logoBg}`}
                    >
                      <ProjectLogo
                        slug={proj.slug}
                        adapter={proj.adapter}
                        name={proj.name}
                      />
                    </div>
                    <div className="shrink-0">{badge}</div>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2
                      className={`text-xl font-semibold tracking-tight ${
                        isTitanX ? "text-zinc-300" : "text-white"
                      }`}
                    >
                      {proj.name}
                    </h2>
                    <span className="text-xs text-zinc-500">
                      {proj.chain} ·{" "}
                      {isKin
                        ? "6h Auto-Mint"
                        : isTitanX
                          ? `${proj.logged_in_count || 0}/${proj.total_accounts} sessions`
                          : proj.default_region}
                    </span>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                    {proj.description || "Daily check-in and score tracker."}
                  </p>

                  {is4D && fourDRoadmap && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span className="rounded-full bg-zinc-900 px-3 py-1 text-xs text-zinc-300">
                        {fourDRoadmap.s1.ended
                          ? "Season 1 done"
                          : `Season 1 · ${fourDRoadmap.s1.days}d left`}
                      </span>
                      <span className="rounded-full bg-amber-400/10 px-3 py-1 text-xs text-amber-300">
                        {fourDRoadmap.token.ended
                          ? "$4D launch window"
                          : `$4D TGE · ${fourDRoadmap.token.days}d`}
                      </span>
                    </div>
                  )}

                  <div className="mt-5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="text-zinc-400">
                        {isKin ? "Session " : isTitanX ? "Traded today " : "Check-ins "}
                        <strong className="font-medium text-white">
                          {isKin
                            ? proj.kin_linked
                              ? "Linked"
                              : "Not linked"
                            : `${proj.checked_in_today} / ${proj.total_accounts}`}
                        </strong>
                      </span>
                      <span className="text-zinc-400">
                        {isKin ? "Balance " : isTitanX ? "Volume " : "Score "}
                        <strong className="font-medium text-white">
                          {isKin
                            ? `${Number(proj.kin_balance || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`
                            : isTitanX
                              ? `$${Number(proj.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`
                              : `${proj.total_score.toLocaleString()} pts`}
                        </strong>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isKin
                            ? proj.kin_is_mining
                              ? "bg-emerald-400"
                              : "bg-sky-400/80"
                            : "bg-white"
                        }`}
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
                  </div>
                </div>

                <div className="mt-6 flex items-center gap-2.5">
                  {isTitanX ? (
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-zinc-900/70 px-4 py-2.5 text-sm font-medium text-zinc-500"
                    >
                      <Ban className="h-4 w-4" />
                      Unavailable
                    </button>
                  ) : (
                    <Link
                      href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 text-sm font-medium text-white transition hover:border-zinc-600 hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-white"
                    >
                      Open Workspace
                      <ArrowUpRight className="h-4 w-4 text-zinc-400 transition group-hover:text-white" />
                    </Link>
                  )}

                  {is4D && (
                    <button
                      onClick={() => handleQuickBuzz(proj.slug)}
                      disabled={buzzingSlug === proj.slug || proj.pending_today === 0}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Zap className="h-4 w-4" />
                      {buzzingSlug === proj.slug ? "Buzzing..." : "Buzz"}
                    </button>
                  )}
                </div>
              </section>
            );
          })}

          {/* Add Next Project Card matching /more */}
          <button
            onClick={() => setShowAddModal(true)}
            className="group flex flex-col items-start justify-between rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/45 p-6 text-left backdrop-blur-sm transition hover:border-zinc-600 hover:bg-zinc-900/40 focus-visible:ring-2 focus-visible:ring-white"
          >
            <div className="mb-5 flex w-full items-center justify-between">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-900 text-zinc-300 transition group-hover:bg-zinc-800 group-hover:text-white">
                <Plus size={22} />
              </div>
              <ArrowUpRight
                className="text-zinc-600 transition group-hover:text-white"
                size={20}
              />
            </div>
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-white">
                Add Next Project
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                Reuse your existing Chrome profiles, socials, and wallet addresses automatically.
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
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Add New Project</h3>
          <button onClick={onClose} className="text-zinc-400 transition hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Project Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sahara AI / Somnia"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs text-zinc-400">Chain</label>
              <input
                value={chain}
                onChange={(e) => setChain(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs text-zinc-400">Score / Check-in</label>
              <input
                type="number"
                min={1}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Contract Address (Optional)</label>
            <input
              value={contractAddress}
              onChange={(e) => setContractAddress(e.target.value)}
              placeholder="0x..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-zinc-400">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes or check-in schedule..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-900/90 px-3.5 py-2.5 text-sm text-white focus:border-zinc-600 focus:outline-none"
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
              className="rounded-xl border border-zinc-800 px-4 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-600 hover:bg-zinc-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-white px-4 py-2.5 text-sm font-medium text-black transition hover:bg-zinc-200 disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create Project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
