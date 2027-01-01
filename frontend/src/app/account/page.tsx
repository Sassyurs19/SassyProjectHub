"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  ShieldCheck,
  Trophy,
  UserCircle2,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  AnalysisOverview,
  clearApiCache,
  fetchAnalysis,
  fetchMe,
  getCachedData,
  getCachedMe,
  isActiveJoinedProject,
  UserProfile,
  warmDashboardData,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

export default function UserAccountPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [analysis, setAnalysis] = useState<AnalysisOverview | null>(() =>
    isFirebaseConfigured ? getCachedData<AnalysisOverview>("analysis") : null
  );
  const [loading, setLoading] = useState(() =>
    isFirebaseConfigured ? !getCachedData<AnalysisOverview>("analysis") : true
  );
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [me, overview] = await Promise.all([fetchMe(), fetchAnalysis()]);
    setUser(me);
    setAnalysis(overview);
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
      const cachedAnalysis = getCachedData<AnalysisOverview>("analysis");
      if (cachedMe) setUser(cachedMe);
      if (cachedAnalysis) {
        setAnalysis(cachedAnalysis);
        setLoading(false);
      }
      try {
        await load();
        warmDashboardData();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load user profile.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [load, router]);

  async function handleSignOut() {
    clearApiCache();
    await signOut(getFirebaseAuth());
    router.replace("/");
  }

  if (loading) {
    return (
      <div className="min-h-screen">
        <Navbar user={user} />
        <LoadingScreen />
      </div>
    );
  }

  const activeProjectCount = analysis
    ? analysis.projects.filter(isActiveJoinedProject).length
    : 0;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-5xl px-4 pt-6 pb-24 sm:px-6 md:py-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">User Profile</h1>
            <p className="text-xs text-zinc-400 sm:text-sm">
              Main Google operator identity, vault security posture, and workspace totals.
            </p>
          </div>
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-800/60 bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-900/60"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {user && (
          <div className="space-y-6">
            {/* Main Operator Card */}
            <section className="rounded-2xl border border-zinc-800/60 bg-[#050505] p-4 sm:p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="flex min-w-0 items-center gap-4">
                  {user.picture ? (
                    <img
                      src={user.picture}
                      alt={user.name}
                      className="h-14 w-14 shrink-0 rounded-2xl border border-zinc-800/60 object-cover sm:h-16 sm:w-16"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-zinc-800/60 bg-black text-white sm:h-16 sm:w-16">
                      <UserCircle2 className="h-7 w-7 sm:h-8 sm:w-8" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-bold text-white sm:text-xl">{user.name}</h2>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> VERIFIED GOOGLE
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 truncate text-xs text-zinc-300">
                      <Mail className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span className="truncate">{user.email}</span>
                    </div>
                    <div className="mt-1 break-all font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                      UID: {user.uid}
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Link
                    href="/projects"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black hover:bg-zinc-200 sm:w-auto sm:py-2"
                  >
                    Open Projects <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </section>

            {/* Account Metrics */}
            {analysis?.kpis && (
              <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <MetricTile label="Active Projects" value={String(activeProjectCount)} />
                <MetricTile label="Chrome Profiles" value={String(analysis.kpis.total_profiles)} />
                <MetricTile
                  label="Encrypted Keys"
                  value={`${analysis.kpis.keys_configured} / ${analysis.kpis.total_profiles}`}
                />
                <MetricTile
                  label="Total Score"
                  value={`${analysis.kpis.total_score} pts`}
                  icon={<Trophy className="h-4 w-4 text-emerald-400" />}
                />
              </section>
            )}

            {/* Security Architecture Card */}
            <section className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-zinc-800/60 bg-[#050505] p-5">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>Workspace Isolation</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  All your projects, Chrome profiles, socials, wallet addresses, and history are
                  strictly scoped to your Firebase UID (<code className="text-zinc-200">{user.uid.slice(0, 10)}...</code>).
                  Other signed-in users cannot view or access any of your accounts.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-800/60 bg-[#050505] p-5">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                  <KeyRound className="h-4 w-4 text-white" />
                  <span>Write-Only Private Key Vault</span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">
                  Private keys entered inside any project&apos;s profile drawer are encrypted with
                  HKDF + AES-256-GCM before saving to Firestore and are decrypted only in backend
                  memory during a Buzz execution.
                </p>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function MetricTile({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800/60 bg-[#050505] p-4">
      <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 font-[family-name:var(--font-mono)] text-2xl font-bold text-white">
        {value}
      </div>
    </div>
  );
}
