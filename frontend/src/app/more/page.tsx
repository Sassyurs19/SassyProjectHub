"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import {
  ArrowRight,
  Lock,
  RefreshCw,
  Send,
  ShieldCheck,
  Shuffle,
  Terminal,
  Users,
} from "lucide-react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import {
  createReferralBatch,
  fetchMe,
  fetchProjects,
  GasPreviewResponse,
  previewShuffledGas,
  ProjectSummary,
  streamSendGas,
  UserProfile,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

function shortAddr(addr: string) {
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function MorePage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState("4dlabs");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Gas Distributor State (funded key stays in React memory only, never saved)
  const [mode, setMode] = useState<"jumbled" | "direct">("jumbled");
  const [fundingKey, setFundingKey] = useState("");
  const [minBnb, setMinBnb] = useState("0.00010");
  const [maxBnb, setMaxBnb] = useState("0.00018");
  const [skipAboveBnb, setSkipAboveBnb] = useState("0.00008");
  const [minDelay, setMinDelay] = useState("1.0");
  const [maxDelay, setMaxDelay] = useState("2.5");

  const [previewing, setPreviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<GasPreviewResponse | null>(null);
  const [gasProgress, setGasProgress] = useState({ current: 0, total: 0 });
  const [gasLogs, setGasLogs] = useState<string[]>([]);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = logRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [gasLogs]);

  const load = useCallback(async () => {
    const [me, list] = await Promise.all([fetchMe(), fetchProjects()]);
    setUser(me);
    setProjects(list.projects);
    if (list.projects.length > 0 && !list.projects.some((p) => p.slug === "4dlabs")) {
      setSelectedSlug(list.projects[0].slug);
    }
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
        setError(err instanceof Error ? err.message : "Failed to load More tools.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [load, router]);

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (!fundingKey.trim()) {
      setError("Enter your funded wallet private key first.");
      return;
    }
    setError(null);
    setPreviewing(true);
    setGasLogs(["> Checking live BSC balances and shuffling recipient plan..."]);
    try {
      const res = await previewShuffledGas({
        project_slug: selectedSlug,
        funding_private_key: fundingKey.trim(),
        min_bnb: minBnb.trim() || "0.00010",
        max_bnb: maxBnb.trim() || "0.00018",
        skip_above_bnb: skipAboveBnb.trim() || "0.00008",
        mode,
      });
      setPreview(res);
      setGasLogs((prev) => [
        ...prev,
        `[PREVIEW] Mode: ${res.mode === "jumbled" ? "Multi-Hop Jumbled Relay" : "Direct Shuffled"} · Sender ${shortAddr(res.sender_address)} (${res.sender_balance_bnb} BNB)`,
        `[PREVIEW] Wallets pending: ${res.pending_count} · Total hops: ${res.hop_count || res.pending_count} (${res.root_hop_count || res.pending_count} from Funding) · Already funded: ${res.already_funded_count}`,
        `[PREVIEW] Funding cost: ${res.total_cost_bnb} BNB · Sufficient: ${res.sufficient_balance ? "YES" : "NO"}`,
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to build gas preview.";
      setError(msg);
      setGasLogs((prev) => [...prev, `! Error: ${msg}`]);
    } finally {
      setPreviewing(false);
    }
  }

  async function handleSendGas() {
    if (!fundingKey.trim() || !preview || preview.plan.length === 0) return;
    setError(null);
    setSending(true);
    setGasProgress({ current: 0, total: preview.plan.length });
    setGasLogs((prev) => [
      ...prev,
      `> Sending shuffled gas to ${preview.plan.length} wallet(s)...`,
    ]);

    try {
      await streamSendGas(
        {
          project_slug: selectedSlug,
          funding_private_key: fundingKey.trim(),
          plan: preview.plan,
          min_bnb: minBnb.trim() || "0.00010",
          max_bnb: maxBnb.trim() || "0.00018",
          skip_above_bnb: skipAboveBnb.trim() || "0.00008",
          min_delay: parseFloat(minDelay) || 1.0,
          max_delay: parseFloat(maxDelay) || 2.5,
          mode,
        },
        (ev) => {
          if (ev.type === "start") {
            setGasProgress({ current: 0, total: ev.total || 0 });
          } else if (ev.type === "progress") {
            setGasProgress({ current: ev.index || 0, total: ev.total || 0 });
          } else if (ev.type === "result") {
            const hopLabel = `[H${ev.depth || 1}] ${ev.from_profile || "Funding"} -> ${ev.profile_name}`;
            const line =
              ev.status === "Success"
                ? `${hopLabel} | SUCCESS +${ev.amount_bnb} BNB (Bal: ${ev.new_balance_bnb}) · Tx ${shortAddr(ev.tx_hash || "")}`
                : ev.status === "Skipped"
                ? `${hopLabel} | SKIPPED (${ev.reason || "Already funded"})`
                : `${hopLabel} | FAILED (${ev.error || "Transfer failed"})`;
            setGasLogs((prev) => [...prev, line]);
          } else if (ev.type === "done") {
            setGasLogs((prev) => [
              ...prev,
              `✓ Done -> Hops Sent: ${ev.sent} | Skipped: ${ev.skipped} | Failed: ${ev.failed} | Funding Balance: ${ev.sender_balance_bnb} BNB`,
            ]);
          } else if (ev.type === "error") {
            setGasLogs((prev) => [...prev, `! Error: ${ev.detail}`]);
          }
        }
      );
      setPreview(null);
      setFundingKey("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gas distribution failed.";
      setError(msg);
      setGasLogs((prev) => [...prev, `! Gas error: ${msg}`]);
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return <LoadingScreen />;
  }

  const pct =
    gasProgress.total > 0
      ? Math.min(100, Math.round((gasProgress.current / gasProgress.total) * 100))
      : 0;

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-24 sm:px-6 md:py-8">
        <div className="mb-6">
          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            More Tools
          </h1>
          <p className="text-xs text-zinc-400 sm:text-sm">
            Create referral wallets, distribute BNB for gas and manage your workspace.
          </p>
        </div>

        <ReferralBatch />

        {/* Jumbled BNB Gas Fee Distributor */}
        <section className="mb-6 rounded-2xl bg-[#070709]/95 p-4 sm:p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white">
                <Shuffle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Jumbled BNB Gas Distributor
                </h2>
                <p className="text-xs text-zinc-400">
                  Multi-hop wallet-to-wallet relay (e.g. Funding → W4 → W5) using your vault keys.
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
              <Lock className="h-3 w-3" /> KEY NEVER SAVED · RAM ONLY
            </span>
          </div>

          <form onSubmit={handlePreview} className="space-y-4">
            {/* Distribution Mode Toggle */}
            <div className="grid grid-cols-1 gap-2 rounded-xl bg-black/75 p-1.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setMode("jumbled");
                  setPreview(null);
                }}
                className={`rounded-lg px-3 py-2 text-left text-xs transition ${
                  mode === "jumbled" ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                <div className="font-semibold">Multi-Hop Jumbled Relay (Recommended)</div>
                <div
                  className={`text-[10px] ${
                    mode === "jumbled" ? "text-zinc-700" : "text-zinc-500"
                  }`}
                >
                  Funding sends lump sums to random wallets, which keep gas and relay onward
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("direct");
                  setPreview(null);
                }}
                className={`rounded-lg px-3 py-2 text-left text-xs transition ${
                  mode === "direct" ? "bg-white text-black" : "text-zinc-400 hover:text-white"
                }`}
              >
                <div className="font-semibold">Direct Shuffled (1-to-Many)</div>
                <div
                  className={`text-[10px] ${
                    mode === "direct" ? "text-zinc-700" : "text-zinc-500"
                  }`}
                >
                  Funding sends varied amounts directly to each wallet in random order
                </div>
              </button>
            </div>

            {/* Funded Wallet Key */}
            <div className="rounded-xl bg-black/75 p-3.5 sm:p-4">
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-white">
                  Funded Wallet Private Key (BSC Mainnet)
                </label>
                <span className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                  Masked · Cleared after send
                </span>
              </div>
              <input
                type="password"
                autoComplete="new-password"
                required
                value={fundingKey}
                onChange={(e) => {
                  setFundingKey(e.target.value);
                  if (preview) setPreview(null);
                }}
                placeholder="Paste 64-char private key of your funded BNB wallet (hidden)"
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2.5 font-[family-name:var(--font-mono)] text-xs text-white placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
            </div>

            {/* Parameters */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Project Wallets</label>
                <select
                  value={selectedSlug}
                  onChange={(e) => {
                    setSelectedSlug(e.target.value);
                    setPreview(null);
                  }}
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-2.5 py-2 text-xs text-white focus:border-zinc-600 focus:outline-none"
                >
                  {projects.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.name} ({p.total_accounts})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Min BNB</label>
                <input
                  value={minBnb}
                  onChange={(e) => setMinBnb(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-2.5 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Max BNB</label>
                <input
                  value={maxBnb}
                  onChange={(e) => setMaxBnb(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-2.5 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Skip If &gt;= BNB</label>
                <input
                  value={skipAboveBnb}
                  onChange={(e) => setSkipAboveBnb(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-2.5 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Min Delay (s)</label>
                <input
                  value={minDelay}
                  onChange={(e) => setMinDelay(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-2.5 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-zinc-400">Max Delay (s)</label>
                <input
                  value={maxDelay}
                  onChange={(e) => setMaxDelay(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-2.5 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-600 focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
                {error}
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <button
                type="submit"
                disabled={previewing || sending || !fundingKey.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800/60 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${previewing ? "animate-spin" : ""}`} />
                {previewing ? "Checking Balances..." : "1. Preview Shuffled Plan"}
              </button>

              <button
                type="button"
                onClick={handleSendGas}
                disabled={
                  sending ||
                  previewing ||
                  !preview ||
                  preview.pending_count === 0 ||
                  !preview.sufficient_balance ||
                  !fundingKey.trim()
                }
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Send className="h-3.5 w-3.5" />
                {sending
                  ? `Sending (${gasProgress.current}/${gasProgress.total})...`
                  : preview
                  ? `2. Send Jumbled Gas (${preview.pending_count})`
                  : "2. Send Jumbled Gas"}
              </button>
            </div>
          </form>

          {/* Preview Summary & Shuffled Recipient List */}
          {preview && (
            <div className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <MiniStat label="Funding Balance" value={`${preview.sender_balance_bnb} BNB`} />
                <MiniStat
                  label="Targets Pending"
                  value={`${preview.pending_count} / ${preview.total_with_address}`}
                />
                <MiniStat
                  label="Already Funded"
                  value={`${preview.already_funded_count} skipped`}
                  tone="green"
                />
                <MiniStat
                  label="Est. Total Cost"
                  value={`${preview.total_cost_bnb} BNB`}
                  tone={preview.sufficient_balance ? "default" : "rose"}
                />
              </div>

              {!preview.sufficient_balance && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
                  Insufficient BNB in {shortAddr(preview.sender_address)} ({preview.sender_balance_bnb}{" "}
                  BNB available, need ~{preview.total_cost_bnb} BNB).
                </div>
              )}

              {preview.plan.length > 0 && (
                <div className="overflow-hidden rounded-xl bg-black/80">
                  <div className="flex items-center justify-between border-b border-zinc-900 px-4 py-2.5 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
                    <span>
                      {preview.mode === "jumbled"
                        ? `Jumbled Multi-Hop Route (${preview.plan.length} hops)`
                        : `Shuffled Direct Queue (${preview.plan.length})`}
                    </span>
                    <span>Gas ~{preview.gas_price_gwei} Gwei</span>
                  </div>
                  <div className="sassy-scroll max-h-64 divide-y divide-zinc-900/70 overflow-y-auto">
                    {preview.plan.map((item) => (
                      <div
                        key={item.hop_id || item.profile_id || item.address}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="mr-2 rounded bg-zinc-900 px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-300">
                            H{item.depth || 1}
                          </span>
                          <span className="text-zinc-400">{item.from_profile || "Funding Wallet"}</span>
                          <span className="mx-1.5 text-zinc-600">→</span>
                          <span className="font-semibold text-white">{item.profile_name}</span>
                          <span className="ml-2 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                            {shortAddr(item.address)}
                          </span>
                        </div>
                        <div className="shrink-0 text-right font-[family-name:var(--font-mono)] text-[11px]">
                          <span className="font-semibold text-emerald-300">+{item.send_bnb} BNB</span>
                          {item.keep_bnb && item.keep_bnb !== item.send_bnb && (
                            <span className="ml-2 text-[10px] text-zinc-500">
                              (keeps {item.keep_bnb})
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Always-visible Non-Clickable Gas Stream Screen */}
          <div className="mt-5 rounded-xl bg-black/80 p-3.5">
            <div className="mb-2 flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
              <span className="inline-flex items-center gap-2 text-zinc-200">
                <Terminal className="h-3.5 w-3.5" />
                <span className="font-semibold tracking-wider text-white">GAS STREAM</span>
              </span>
              <span>{sending ? `${pct}%` : "BSC MAINNET"}</span>
            </div>
            <div className="mb-2 h-1 overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full rounded-full bg-zinc-300 transition-all duration-300"
                style={{ width: `${sending ? pct : gasLogs.length > 0 ? 100 : 0}%` }}
              />
            </div>
            <div
              ref={logRef}
              className="sassy-scroll h-32 overflow-y-auto font-[family-name:var(--font-mono)] text-[11px] leading-relaxed"
            >
              <div className="pointer-events-none select-none space-y-1 text-zinc-300">
                {gasLogs.length === 0 ? (
                  <>
                    <div className="text-zinc-400">
                      [SYSTEM] Enter your funded key above and click &quot;Preview Shuffled Plan&quot;.
                    </div>
                    <div className="text-zinc-500">
                      [GUARD] Wallets already holding &gt;= {skipAboveBnb} BNB are automatically skipped.
                    </div>
                  </>
                ) : (
                  gasLogs.map((line, i) => (
                    <div
                      key={i}
                      className={
                        line.includes("FAILED") || line.startsWith("!")
                          ? "text-rose-300"
                          : line.includes("SUCCESS") || line.startsWith("✓")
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
          </div>
        </section>

        {/* Quick Shortcuts */}
        <section className="grid gap-3 sm:grid-cols-2">
          <Link
            href="/profiles"
            className="flex items-center justify-between rounded-2xl bg-[#070709]/95 p-4 transition hover:bg-zinc-900/70"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 text-white">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">All Chrome Profiles</div>
                <div className="text-xs text-zinc-400">Browse all profiles, socials &amp; wallets</div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400" />
          </Link>

          <Link
            href="/project?slug=4dlabs"
            className="flex items-center justify-between rounded-2xl bg-[#070709]/95 p-4 transition hover:bg-zinc-900/70"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-zinc-900 text-white">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">4DLabs Verify &amp; Buzz</div>
                <div className="text-xs text-zinc-400">Verify check-in status &amp; run Buzz</div>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-zinc-400" />
          </Link>
        </section>
      </main>
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "green" | "rose";
}) {
  const valClass =
    tone === "green"
      ? "text-emerald-300"
      : tone === "rose"
      ? "text-rose-300"
      : "text-white";
  return (
    <div className="rounded-xl bg-black/75 px-3.5 py-2.5">
      <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div className={`mt-1 font-[family-name:var(--font-mono)] text-xs font-semibold ${valClass}`}>
        {value}
      </div>
    </div>
  );
}

function ReferralBatch() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof createReferralBatch>>["created_wallets"]>([]);
  const field = "mt-2 block w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-white";

  return (
    <section className="mb-6 rounded-2xl bg-[#070709]/95 p-4 text-sm sm:p-6">
      <h2 className="text-lg font-semibold">Referral wallets</h2>
      <p className="mt-1 text-zinc-400">
        Codes are saved for tracking only. Buzz attempts a 4DLabs check-in.
        New wallets need BNB for gas. Fund them below, then retry Buzz from the project.
      </p>
      <form className="my-4 grid items-end gap-4 sm:grid-cols-3" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const data = new FormData(event.currentTarget);
        const count = Number(data.get("count"));
        setBusy(true);
        setRows([]);
        setMessage("");
        try {
          const result = await createReferralBatch(String(data.get("code")).trim(), count);
          const wallets = result.created_wallets;
          setRows(wallets);
          const done = wallets.filter(w => w.status === "Success").length;
          setMessage([
            wallets.length + " of " + count + " wallets created. " + done + " checked in.",
            wallets.length < count ? "Creation stopped. Check profiles before retrying." : "",
            !result.history_saved ? "Some Buzz results could not be saved. Verify before retrying." : "",
          ].join(" "));
        } catch {
          setMessage("Batch status unavailable. Check profiles before creating more wallets.");
        } finally {
          setBusy(false);
        }
      }}>
        <label>Referral Code<input className={field} name="code" required maxLength={128}
          pattern={String.raw`\S+`} disabled={busy} /></label>
        <label>Number of Wallets<input className={field} name="count" type="number"
          required min={1} max={10} defaultValue={1} disabled={busy} /></label>
        <button className="rounded-lg bg-white p-3 font-semibold text-black disabled:opacity-50" disabled={busy}>
          {busy ? "Creating wallets..." : "Create & Buzz"}
        </button>
      </form>
      <p role="status" className="break-words font-medium">
        {rows.length > 0 && <span className="text-zinc-400">{rows[0].referral_id} · </span>}
        {message}
      </p>
      {rows.map(row => (
        <div key={row.address} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-zinc-800 pt-2">
          <code className="break-all text-xs text-zinc-400">{row.address}</code>
          {row.tx_hash && <a className="underline" href={"https://bscscan.com/tx/" + row.tx_hash}
            target="_blank" rel="noreferrer">Transaction</a>}
          <span className={row.status === "Success" ? "text-emerald-400" : "text-amber-300"}>
            {row.status}
          </span>
        </div>
      ))}
    </section>
  );
}
