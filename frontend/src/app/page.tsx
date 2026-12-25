"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, signInWithPopup, signOut } from "firebase/auth";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Lock,
  ShieldAlert,
  Terminal,
  Zap,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { fetchMe } from "@/lib/api";
import { getFirebaseAuth, googleProvider, isFirebaseConfigured } from "@/lib/firebase";

export default function LandingPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [deniedEmail, setDeniedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<"4dlabs" | "titanx">("4dlabs");

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setChecking(false);
      return;
    }

    const auth = getFirebaseAuth();
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setDeniedEmail(null);
        setChecking(false);
        return;
      }
      try {
        await fetchMe();
        router.replace("/projects");
      } catch (err) {
        const status = (err as Error & { status?: number }).status;
        if (status === 403) {
          setDeniedEmail(fbUser.email || "Unknown account");
        } else {
          setError(err instanceof Error ? err.message : "Failed to verify session.");
        }
        setChecking(false);
      }
    });
    return () => unsub();
  }, [router]);

  async function handleGoogleLogin() {
    setError(null);
    setSigningIn(true);
    try {
      const auth = getFirebaseAuth();
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    await signOut(getFirebaseAuth());
    setDeniedEmail(null);
    setError(null);
  }

  if (checking) {
    return (
      <LoadingScreen
        title="PROJECT HUB"
        subtitle="INITIALIZING CLOUD CONSOLE..."
      />
    );
  }

  return (
    <main className="relative flex min-h-screen flex-col justify-between overflow-hidden">

      {/* Clean Render-style Glass Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/60] bg-black/45 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Project Hub"
              className="h-9 w-9 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.2)]"
            />
            <span className="text-sm font-semibold tracking-tight text-white">
              Project Hub
            </span>
          </div>

          <nav className="hidden items-center gap-6 text-xs text-zinc-400 md:flex">
            <a href="#preview" className="transition hover:text-white">
              Console
            </a>
            <a href="#architecture" className="transition hover:text-white">
              Architecture
            </a>
            <span className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              BSC Mainnet
            </span>
          </nav>

          <div className="flex items-center gap-3">
            {!deniedEmail && (
              <button
                onClick={handleGoogleLogin}
                disabled={signingIn || !isFirebaseConfigured}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-40"
              >
                {signingIn ? "Connecting..." : "Get Started"}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Render-style Centered + Floating Terminal Hero */}
      <section className="relative z-10 mx-auto w-full max-w-6xl px-4 pb-12 pt-10 sm:px-8 sm:pb-16 sm:pt-14 lg:pt-20">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-zinc-800/60 bg-black/80 px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-[0.14em] text-zinc-300 backdrop-blur sm:mb-6 sm:gap-2.5 sm:px-4 sm:text-[11px] sm:tracking-[0.18em]">
            <Zap className="h-3.5 w-3.5 text-white" />
            Chrome Profiles · Hidden Vault · Daily Buzz
          </div>

          <h1 className="text-4xl font-bold tracking-[-0.03em] text-white sm:text-6xl lg:text-7xl">
            Your Web3 profiles.
            <br />
            <span className="bg-gradient-to-b from-white via-zinc-300 to-zinc-600 bg-clip-text text-transparent">
              Automated to perfection.
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            Manage every Chrome profile, email, Discord, X, MetaMask &amp; Phantom identity inside
            each project. Encrypt private keys write-only and trigger one-click{" "}
            <strong className="text-white">Buzz</strong> check-ins with live analytics and zero
            duplicates.
          </p>

          {/* CTA Area */}
          <div className="mx-auto mt-8 flex max-w-md flex-col items-center gap-3">
            {deniedEmail ? (
              <div className="w-full space-y-3 rounded-2xl border border-rose-500/35 bg-zinc-950/90 p-5 text-left">
                <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
                  <ShieldAlert className="h-4 w-4" /> Invite-Only Access
                </div>
                <p className="text-xs text-zinc-400">
                  Signed in as <span className="text-white">{deniedEmail}</span>. Access is
                  restricted to allowlisted operator emails.
                </p>
                <button
                  onClick={handleSignOut}
                  className="w-full rounded-xl border border-zinc-800/60 bg-black py-2.5 text-xs font-semibold text-white hover:bg-zinc-900"
                >
                  Sign Out &amp; Switch Google Account
                </button>
              </div>
            ) : (
              <>
                {!isFirebaseConfigured && (
                  <div className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-300">
                    Firebase config missing in <code>frontend/.env.local</code>.
                  </div>
                )}
                {error && (
                  <div className="w-full rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
                    {error}
                  </div>
                )}

                <div className="flex w-full flex-col gap-3 sm:flex-row">
                  <button
                    onClick={handleGoogleLogin}
                    disabled={signingIn || !isFirebaseConfigured}
                    className="flex flex-1 items-center justify-center gap-3 rounded-xl bg-white px-5 py-3.5 text-sm font-semibold text-black shadow-[0_0_36px_rgba(255,255,255,0.2)] transition hover:bg-zinc-200 disabled:opacity-40"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    {signingIn ? "Connecting Google..." : "Continue with Google"}
                  </button>
                  <a
                    href="#architecture"
                    className="inline-flex items-center justify-center rounded-xl border border-zinc-800/60 bg-black/80 px-5 py-3.5 text-sm font-medium text-zinc-200 transition hover:border-zinc-800/60 hover:text-white"
                  >
                    Architecture
                  </a>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Floating Render-Style Console Preview Card */}
        <div id="preview" className="animate-float-slow mx-auto mt-14 max-w-4xl">
          <div className="overflow-hidden rounded-2xl border border-zinc-800/60 bg-[#050505]/95 shadow-[0_24px_90px_rgba(255,255,255,0.08)] backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-zinc-800/60 bg-zinc-950 px-5 py-3">
              <div className="flex items-center gap-3">
                <div className="flex gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                </div>
                <span className="inline-flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                  <Terminal className="h-3.5 w-3.5 text-white" />
                  project-hub / projects / {previewTab === "4dlabs" ? "4dlabs / buzz-fixture" : "titanx / perp-engine"}
                </span>
              </div>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
                LIVE ENGINE
              </span>
            </div>

            <div className="grid gap-6 p-6 md:grid-cols-12">
              <div className="flex flex-col justify-between space-y-3 md:col-span-5">
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setPreviewTab("4dlabs")}
                    className={`flex w-full items-center gap-3 rounded-xl border bg-black p-3 text-left transition ${
                      previewTab === "4dlabs"
                        ? "border-white/40 ring-1 ring-white/15"
                        : "border-zinc-800/60 opacity-80 hover:opacity-100"
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800/60 bg-zinc-950 p-1.5">
                      <img
                        src="/4dlabs-logo.png"
                        alt="4DLabs"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white">4DLabs · Prelude</div>
                        <span className="font-[family-name:var(--font-mono)] text-[9px] text-emerald-400">
                          ● ACTIVE
                        </span>
                      </div>
                      <div className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                        BSC Mainnet · Region ASN
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewTab("titanx")}
                    className={`flex w-full items-center gap-3 rounded-xl border bg-black p-3 text-left transition ${
                      previewTab === "titanx"
                        ? "border-white/40 ring-1 ring-white/15"
                        : "border-zinc-800/60 opacity-80 hover:opacity-100"
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800/60 bg-zinc-950 p-1.5">
                      <img
                        src="/titanx-logo.svg"
                        alt="Titan X Testnet"
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white">Titan X · Testnet</div>
                        <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[9px] text-amber-300">
                          MAINTENANCE
                        </span>
                      </div>
                      <div className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
                        Canton Devnet · Perp Engine
                      </div>
                    </div>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 font-[family-name:var(--font-mono)] text-[11px]">
                  <div className="rounded-xl border border-zinc-800/60 bg-black p-3">
                    <div className="text-[10px] text-zinc-500">PROFILES</div>
                    <div className="mt-1 text-base font-bold text-white">10 → ∞</div>
                  </div>
                  <div className="rounded-xl border border-zinc-800/60 bg-black p-3">
                    <div className="text-[10px] text-zinc-500">ENCRYPTION</div>
                    <div className="mt-1 text-base font-bold text-white">AES-GCM</div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-between overflow-x-auto rounded-xl border border-zinc-800/60 bg-black p-3.5 font-[family-name:var(--font-mono)] text-[10px] leading-relaxed sm:p-4 sm:text-[11px] md:col-span-7">
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-800/60 pb-2">
                    <span className="text-zinc-500">
                      {previewTab === "4dlabs"
                        ? "$ buzz --project 4dlabs --region ASN"
                        : "$ titanx --network canton-devnet --markets BTC,ETH,SOL,CC"}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPreviewTab("4dlabs")}
                        className={`rounded px-2 py-0.5 text-[10px] transition ${
                          previewTab === "4dlabs" ? "bg-white text-black font-semibold" : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        4DLabs
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab("titanx")}
                        className={`rounded px-2 py-0.5 text-[10px] transition ${
                          previewTab === "titanx" ? "bg-white text-black font-semibold" : "text-zinc-400 hover:text-white"
                        }`}
                      >
                        TitanX
                      </button>
                    </div>
                  </div>

                  {previewTab === "4dlabs" ? (
                    <div className="space-y-1">
                      <div className="text-zinc-300">
                        [01/20] Backup 01 (Profile 23) → <span className="text-emerald-400">SUCCESS</span> · +5 pts · 0xbf86...Ce5D
                      </div>
                      <div className="text-zinc-300">
                        [02/20] Backup 02 (Profile 27) → <span className="text-emerald-400">SUCCESS</span> · +5 pts · 0xbe1b...D538
                      </div>
                      <div className="text-zinc-500">
                        [05/20] Backup 05 (Profile 33) → <span className="text-zinc-400">SKIPPED</span> (already checked in today)
                      </div>
                      <div className="text-zinc-300">
                        [20/20] Backup 20 (Profile 41) → <span className="text-emerald-400">SUCCESS</span> · +5 pts · 0xC717...0f01
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="text-amber-300">
                        [NOTICE] Titan X Testnet is currently under Service Maintenance
                      </div>
                      <div className="text-zinc-300">
                        [01/10] Backup 01 · Canton Session → <span className="text-emerald-400">READY</span> · 240.50 USDCX
                      </div>
                      <div className="text-zinc-300">
                        [02/10] Backup 02 · BTC-USDCX → <span className="text-indigo-300">INDEXED</span> · $1,240 vol · +18 pts
                      </div>
                      <div className="text-zinc-400">
                        [SYNC] Isolated leaderboard &amp; 14-day volume metrics preserved
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-4 border-t border-zinc-800/60 pt-2.5 text-white">
                  {previewTab === "4dlabs"
                    ? "✓ Completed Batch · Privy Token Cached · Zero Duplicate Gas Spent"
                    : "✓ Isolated Engine · Maintenance Guard Active · Multi-Project Workspace Ready"}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Architecture Pillars */}
        <div
          id="architecture"
          className="mt-16 grid gap-4 border-t border-zinc-800/60 pt-10 sm:grid-cols-3"
        >
          <Pillar
            icon={<Lock className="h-4 w-4 text-white" />}
            title="Write-Only Encrypted Vault"
            desc="Keys are encrypted with per-user HKDF + AES-256-GCM. Once saved, keys are never displayed or sent back to any browser."
          />
          <Pillar
            icon={<BarChart3 className="h-4 w-4 text-white" />}
            title="User Profile, History & Analysis"
            desc="Dedicated User Profile, cross-project History ledger, and 14-day Analysis telemetry with leaderboard scores."
          />
          <Pillar
            icon={<Bell className="h-4 w-4 text-white" />}
            title="CSV, Manual & Buzz Fixture"
            desc="Keep profiles boxed & scrollable inside each project, add manually without CSVs, and trigger selective or full Buzz."
          />
        </div>
      </section>

      <footer className="relative z-10 border-t border-zinc-800/60 bg-black/80 px-4 py-5 text-center font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
        Project Hub
      </footer>
    </main>
  );
}

function Pillar({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-800/60 bg-[#050505]/90 p-5 transition hover:border-zinc-800/60">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
        {icon}
        <span>{title}</span>
      </div>
      <p className="text-xs leading-relaxed text-zinc-400">{desc}</p>
    </div>
  );
}
