"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowRight, Plus, X, Zap } from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  createProject,
  fetchMe,
  fetchProjects,
  ProjectSummary,
  streamBuzz,
  UserProfile,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

export default function ProjectsHubPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [buzzingSlug, setBuzzingSlug] = useState<string | null>(null);
  const [buzzStatus, setBuzzStatus] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);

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
    return <LoadingScreen title="SASSYPROJECT HUB" subtitle="LOADING PROJECTS..." />;
  }

  const totalPendingAll = projects.reduce((sum, p) => sum + p.pending_today, 0);
  const totalScoreAll = projects.reduce((sum, p) => sum + p.total_score, 0);
  const totalAccountsAll = projects.reduce((sum, p) => sum + p.total_accounts, 0);
  const totalDoneAll = projects.reduce((sum, p) => sum + p.checked_in_today, 0);

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-24 sm:px-6 md:py-7">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-white">Projects</h1>
            <p className="text-xs text-zinc-400">
              Select a project to manage Chrome profiles, encrypted keys, and daily Buzz.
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

        {/* Sleek Unified Hairline Strip */}
        <div className="mb-6 grid grid-cols-2 gap-[1px] overflow-hidden rounded-xl border border-zinc-800/60 bg-zinc-900/60 backdrop-blur-sm sm:grid-cols-4">
          <SummaryCell
            label="Daily Reminder"
            value={totalPendingAll > 0 ? `${totalPendingAll} pending` : "All caught up"}
            tone={totalPendingAll > 0 ? "amber" : "green"}
          />
          <SummaryCell
            label="Checked In Today"
            value={`${totalDoneAll} / ${totalAccountsAll}`}
          />
          <SummaryCell label="Portfolio Score" value={`${totalScoreAll} pts`} />
          <SummaryCell label="Active Projects" value={String(projects.length)} />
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
            const is4d = proj.slug === "4dlabs";
            return (
              <div
                key={proj.slug}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800/60 bg-[#050505]/85 p-5 backdrop-blur-sm transition hover:border-zinc-800/60"
              >
                <div>
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800/60 bg-black p-1.5">
                        {is4d ? (
                          <img
                            src="/4dlabs-logo.png"
                            alt={proj.name}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-white">
                            {proj.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div>
                        <h2 className="text-base font-semibold text-white">{proj.name}</h2>
                        <span className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                          {proj.chain} · {proj.default_region}
                        </span>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px]">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          proj.total_accounts === 0
                            ? "bg-zinc-500"
                            : proj.pending_today === 0
                            ? "bg-emerald-400"
                            : "bg-amber-400"
                        }`}
                      />
                      <span
                        className={
                          proj.total_accounts === 0
                            ? "text-zinc-400"
                            : proj.pending_today === 0
                            ? "text-emerald-300"
                            : "text-amber-300"
                        }
                      >
                        {proj.total_accounts === 0
                          ? "Empty"
                          : proj.pending_today === 0
                          ? "All done"
                          : `${proj.pending_today} pending`}
                      </span>
                    </span>
                  </div>

                  <p className="mb-4 text-xs leading-relaxed text-zinc-400">
                    {proj.description || "Daily check-in & score tracker."}
                  </p>

                  <div className="mb-5 space-y-2">
                    <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[11px]">
                      <span className="text-zinc-400">
                        Check-ins:{" "}
                        <strong className="text-white">
                          {proj.checked_in_today} / {proj.total_accounts}
                        </strong>
                      </span>
                      <span className="text-zinc-400">
                        Score: <strong className="text-white">{proj.total_score} pts</strong>
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-white transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/project?slug=${encodeURIComponent(proj.slug)}`}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-800/60 bg-white/[0.03] px-3 py-2 text-xs font-medium text-white transition hover:border-zinc-800/60 hover:bg-zinc-900/80]"
                  >
                    Open Workspace <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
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

function SummaryCell({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "green" | "amber";
}) {
  const valClass =
    tone === "green"
      ? "text-emerald-300"
      : tone === "amber"
      ? "text-amber-300"
      : "text-white";
  return (
    <div className="bg-[#050505]/95 px-4 py-3">
      <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div className={`mt-1 text-sm font-bold sm:text-base ${valClass}`}>{value}</div>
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
