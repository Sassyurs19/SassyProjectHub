"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Send } from "lucide-react";
import { fetchProjects, GasPreviewResponse, previewShuffledGas, ProjectSummary, streamSendGas, GasStreamEvent } from "@/lib/api";

function shortAddr(addr: string) {
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function GasDistributorPage() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedSlug, setSelectedSlug] = useState("4dlabs");
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<GasStreamEvent[]>([]);
  const [summary, setSummary] = useState("");
  useEffect(() => {
    fetchProjects().then(({ projects }) => {
      setProjects(projects);
      if (!projects.some(p => p.slug === "4dlabs")) setSelectedSlug(projects[0]?.slug ?? "");
    }).catch(() => setError("Could not load projects. Refresh to retry."));
  }, []);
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
  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (!fundingKey.trim()) {
      setError("Enter your funded wallet private key first.");
      return;
    }
    setError(null);
    setPreviewing(true);
    setPreview(null);
    setSummary("");
    setResults([]);
    try {
      const res = await previewShuffledGas({
        project_slug: selectedSlug,
        funding_private_key: fundingKey.trim(),
        min_bnb: minBnb.trim() || "0.00010",
        max_bnb: maxBnb.trim() || "0.00018",
        skip_above_bnb: skipAboveBnb.trim() || "0.00008",
      });
      setPreview(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to build gas preview.";
      setError(msg);
    } finally {
      setPreviewing(false);
    }
  }

  async function handleSendGas() {
    if (!fundingKey.trim() || !preview || preview.plan.length === 0) return;
    setError(null);
    setSending(true);
    setGasProgress({ current: 0, total: preview.plan.length });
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
        },
        (ev) => {
          if (ev.type === "start") {
            setGasProgress({ current: 0, total: ev.total || 0 });
          } else if (ev.type === "progress") {
            setGasProgress({ current: ev.index || 0, total: ev.total || 0 });
          } else if (ev.type === "result") {
            setResults(prev => [...prev, ev]);
          } else if (ev.type === "done") {
            setSummary(`${ev.sent} sent · ${ev.skipped} skipped · ${ev.failed} failed`);
          } else if (ev.type === "error") {
            setError("Transfer interrupted. Check balances before retrying.");
          }
        }
      );
    } catch {
      setError("Transfer interrupted. Check balances before retrying.");
    } finally {
      setPreview(null);
      setFundingKey("");
      setSending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold">Gas Distributor</h1>
      <p className="mb-6 mt-2 text-sm text-zinc-400">Multi-Hop Jumbled Relay requires at least two eligible wallets, including one with a saved key.</p>
      <form onSubmit={handlePreview} onChange={() => setPreview(null)}>
        <fieldset disabled={previewing || sending} className="space-y-4">
          {/* Funded Wallet Key */}
          <div className="rounded-xl bg-black/75 p-3.5 sm:p-4">
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-white">
                Funded Wallet Private Key (BSC Mainnet)
              </label>
              <span className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                Sent to server for preview and execution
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
              disabled={previewing || sending || !fundingKey.trim() || !projects.length}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800/60 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${previewing ? "animate-spin" : ""}`} />
              {previewing ? "Checking Balances..." : "1. Preview route"}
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
                ? `2. Send BNB (${preview.pending_count})`
                : "2. Send BNB"}
            </button>
          </div>
        </fieldset>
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
                  Multi-Hop Jumbled Relay ({preview.plan.length} hops)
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

      <div role="status" className="mt-4 text-sm">
        {sending ? `Processing hop ${gasProgress.current} of ${gasProgress.total}` : summary}
      </div>
      {results.map((row, index) => (
        <div key={index} className="flex flex-wrap justify-between gap-2 border-t border-zinc-800 py-3 text-sm">
          <span className="break-all">{row.profile_name}</span>
          {row.tx_hash && <a href={`https://bscscan.com/tx/${row.tx_hash}`} target="_blank" rel="noreferrer" className="underline">Transaction</a>}
          <span>{row.status}</span>
        </div>
      ))}
    </section>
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
