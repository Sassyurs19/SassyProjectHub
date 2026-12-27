"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowRight, Ban, Plus, X, Zap } from "lucide-react";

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

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-24 sm:px-6 md:py-7">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-white">Projects</h1>
            <p className="text-xs text-zinc-400">
              Select a project to manage Chrome profiles, encrypted keys, and automated runs.
            </p>
          </div>

          <button
            onClick={() => setShowAddModal(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Project
          </button>
        </div>

        {/* Sleek Unified Hairline Strip (No Project Collisions) */}
        <div className="mb-6 grid grid-cols-2 gap-[1px] overflow-hidden rounded-xl border border-zinc-800/60 bg-zinc-900/60 backdrop-blur-sm sm:grid-cols-4">
          <SummaryCell
            label="4DLabs Today"
            value={`${totalDoneCheckin} / ${totalAccountsCheckin}`}
          />
          <SummaryCell label="4DLabs Score" value={`${totalScoreAll} pts`} />
          <SummaryCell
            label="Kin ID Balance"
            value={`${Number(kinProject?.kin_balance || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`}
          />
          <SummaryCell
            label="Kin ID Miner"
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
          <div className="mb-5 flex items-center justify-between rounded-xl border border-zinc-800/60 bg-[#050505]/90 px-4 py-2.5 font-[family-name:var(--font-mono)] text-xs text-white">
            <span>{buzzStatus}</span>
            {!buzzingSlug && (
              <button
                onClick={() => setBuzzStatus(null)}
                className="text-[10px] text-zinc-500 hover:text-white"
              >
                CLEAR
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Balanced Projects Grid */}
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((proj) => {
            const pct =
              proj.total_accounts > 0
                ? Math.round((proj.checked_in_today / proj.total_accounts) * 100)
                : 0;
            const isTitanX = proj.adapter === "titanx" || proj.slug === "titanx";
            const isKin = proj.adapter === "kin" || proj.slug === "kin-id";
            return (
              <div
                key={proj.slug}
                className={`flex flex-col justify-between rounded-2xl border border-zinc-800/60 bg-[#050505]/85 p-5 backdrop-blur-sm transition ${
                  isTitanX ? "opacity-75" : "hover:border-zinc-700/80"
                }`}
              >
                <div>
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800/60 bg-black p-1.5">
                        <ProjectLogo
                          slug={proj.slug}
                          adapter={proj.adapter}
                          name={proj.name}
                        />
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-white">{proj.name}</h2>
                        <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                          {proj.chain} ·{" "}
                          {isKin
                            ? "6h Auto-Mint"
                            : isTitanX
                              ? `${proj.logged_in_count || 0}/${proj.total_accounts} Sessions`
                              : proj.default_region}
                        </span>
                      </div>
                    </div>

                    {isKin ? (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider ${
                          !proj.kin_linked
                            ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                            : proj.kin_is_mining
                              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                        }`}
                      >
                        {!proj.kin_linked ? "Setup Needed" : proj.kin_is_mining ? "Mining" : "Idle"}
                      </span>
                    ) : isTitanX ? (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        <Ban className="h-3 w-3" />
                        Unavailable
                      </span>
                    ) : (
                      proj.total_accounts > 0 &&
                      !proj.pending_today && (
                        <span className="text-xs text-emerald-300">Complete</span>
                      )
                    )}
                  </div>

                  <p className="mb-4 text-xs leading-relaxed text-zinc-400">
                    {proj.description || "Daily check-in & score tracker."}
                  </p>

                  {proj.adapter === "4dlabs" && fourDRoadmap && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-black/70 px-3 py-1.5 font-[family-name:var(--font-mono)] text-[10px]">
                      <span className="text-zinc-300">
                        {fourDRoadmap.s1.ended ? "Season 1 Done" : `Season 1 · ${fourDRoadmap.s1.days}d left`}
                      </span>
                      <span className="text-white">
                        {fourDRoadmap.token.ended ? "$4D Launch Window" : `$4D TGE · ${fourDRoadmap.token.days}d`}
                      </span>
                    </div>
                  )}

                  <div className="mb-5 space-y-2">
                    <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[11px]">
                      <span className="text-zinc-400">
                        {isKin ? "Session: " : isTitanX ? "Traded today: " : "Check-ins: "}
                        <strong className="text-white">
                          {isKin
                            ? proj.kin_linked
                              ? "Linked"
                              : "Not linked"
                            : `${proj.checked_in_today} / ${proj.total_accounts}`}
                        </strong>
                      </span>
                      <span className="text-zinc-400">
                        {isKin ? "Balance: " : isTitanX ? "Vol / Pts: " : "Score: "}
                        <strong className="text-white">
                          {isKin
                            ? `${Number(proj.kin_balance || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} KIN`
                            : isTitanX
                              ? `$${Number(proj.total_volume || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} · ${proj.total_score} pts`
                              : `${proj.total_score} pts`}
                        </strong>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-white transition-all"
                        style={{
                          width: `${isKin ? (proj.kin_is_mining ? 100 : proj.kin_linked ? 35 : 0) : pct}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {isTitanX ? (
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="inline-flex flex-1 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-3 py-2 text-xs font-medium text-zinc-500"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Unavailable
                    </button>
                  ) : (
                    <Link
                      href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-800/60 bg-white/[0.03] px-3 py-2 text-xs font-medium text-white transition hover:border-zinc-700 hover:bg-zinc-900/80"
                    >
                      Open Workspace <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                  {proj.adapter === "4dlabs" && (
                    <button
                      onClick={() => handleQuickBuzz(proj.slug)}
                      disabled={buzzingSlug === proj.slug || proj.pending_today === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {buzzingSlug === proj.slug ? "Buzzing..." : "Buzz"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Add New / Future Project Slot */}
          <button
            onClick={() => setShowAddModal(true)}
            className="flex min-h-[210px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-800/60 bg-[#050505]/45 p-6 text-center transition hover:border-zinc-800/60 hover:bg-[#050505]/70"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800/60 bg-black text-zinc-300">
              <Plus className="h-5 w-5" />
            </div>
            <div className="text-sm font-medium text-white">Add Next Project</div>
            <div className="max-w-xs text-xs text-zinc-500">
              Reuses your existing Chrome profiles, socials, and wallet addresses automatically.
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

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[#050505]/95 px-4 py-3">
      <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div className="mt-1 break-words text-sm font-bold text-white sm:text-base">{value}</div>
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
      <div className="w-full max-w-md rounded-2xl border border-zinc-800/60 bg-[#050505] p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Add New Project</h3>
          <button onClick={onClose} className="text-zinc-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Project Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sahara AI / Somnia"
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Chain</label>
              <input
                value={chain}
                onChange={(e) => setChain(e.target.value)}
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Score / Check-in</label>
              <input
                type="number"
                min={1}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Contract Address (Optional)</label>
            <input
              value={contractAddress}
              onChange={(e) => setContractAddress(e.target.value)}
              placeholder="0x..."
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes or check-in schedule..."
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
            />
          </div>

          {err && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {err}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-zinc-800/60 px-4 py-2 text-xs text-zinc-300 hover:bg-zinc-900/60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-50"
            >
              {saving ? "Creating..." : "Create Project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
