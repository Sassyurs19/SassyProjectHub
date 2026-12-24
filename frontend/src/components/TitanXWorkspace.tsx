"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  KeyRound,
  LogIn,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";

import { ProjectLogo } from "@/components/ProjectLogo";
import { RunPanel } from "@/components/RunPanel";
import {
  AccountRow,
  ProjectSummary,
  streamTitanXCloseAll,
  streamTitanXLoginSync,
  streamTitanXTrade,
} from "@/lib/api";

const ALL_MARKETS = ["BTC-USDCX", "ETH-USDCX", "SOL-USDCX", "CC-USDCX"] as const;

function shortAddr(addr: string) {
  if (!addr) return "—";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function fmtUsd(val: number | undefined) {
  const n = Number(val || 0);
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function TitanXWorkspace({
  slug,
  project,
  accounts,
  deleting,
  error,
  onOpenImport,
  onSelectProfile,
  onDeleteProfile,
  onReload,
}: {
  slug: string;
  project: ProjectSummary | undefined;
  accounts: AccountRow[];
  deleting: boolean;
  error: string | null;
  onOpenImport: () => void;
  onSelectProfile: (id: string) => void;
  onDeleteProfile: (account: AccountRow) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "traded" | "open_pos" | "onboard">("all");
  const [sortBy, setSortBy] = useState<"name" | "volume" | "points" | "balance">("name");
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  // Login & Referral state
  const [referralInput, setReferralInput] = useState("");
  const [forceRelogin, setForceRelogin] = useState(false);

  // Randomized Auto-Trade config
  const [markets, setMarkets] = useState<string[]>(["BTC-USDCX", "ETH-USDCX", "SOL-USDCX", "CC-USDCX"]);
  const [minLeverage, setMinLeverage] = useState(5);
  const [maxLeverage, setMaxLeverage] = useState(15);
  const [sizePctMin, setSizePctMin] = useState(80);
  const [sizePctMax, setSizePctMax] = useState(96);
  const [minHoldSec, setMinHoldSec] = useState(10);
  const [maxHoldSec, setMaxHoldSec] = useState(45);
  const [tradesPerWallet, setTradesPerWallet] = useState(2);
  const [dailyVolumeTarget, setDailyVolumeTarget] = useState(0);
  const [minBalanceUsdcx, setMinBalanceUsdcx] = useState(25);
  const [slippageBps, setSlippageBps] = useState(80);
  const [minWalletDelaySec, setMinWalletDelaySec] = useState(1.5);
  const [maxWalletDelaySec, setMaxWalletDelaySec] = useState(5.0);
  const [shuffled, setShuffled] = useState(true);

  const [runningMode, setRunningMode] = useState<"login" | "trade" | "close" | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [logs, setLogs] = useState<string[]>([]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = accounts.filter((a) => {
      if (filter === "active" && !a.session_active) return false;
      if (filter === "traded" && !a.traded_today) return false;
      if (filter === "open_pos" && !(a.open_positions_count && a.open_positions_count > 0)) return false;
      if (filter === "onboard" && !a.needs_onboard) return false;
      if (!q) return true;
      return (
        a.profile_name.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        a.chrome_dir.toLowerCase().includes(q) ||
        a.metamask_address.toLowerCase().includes(q) ||
        (a.code_used || "").toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => {
      if (sortBy === "volume") {
        const diff = (b.total_volume || 0) - (a.total_volume || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "points") {
        const diff = (b.total_score || 0) - (a.total_score || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === "balance") {
        const diff = (b.balance_usdcx || 0) - (a.balance_usdcx || 0);
        if (diff !== 0) return diff;
      }
      return a.profile_name.localeCompare(b.profile_name, undefined, { numeric: true });
    });
    return list;
  }, [accounts, filter, search, sortBy]);

  const busy = runningMode !== null || deleting;
  const selectedIds = Array.from(checkedIds);
  const targetCount = selectedIds.length || accounts.length;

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

  function toggleMarket(mkt: string) {
    setMarkets((prev) => {
      if (prev.includes(mkt)) {
        return prev.length > 1 ? prev.filter((m) => m !== mkt) : prev;
      }
      return [...prev, mkt];
    });
  }

  async function handleLoginSync() {
    if (!accounts.length) return;
    setRunningMode("login");
    setProgress({ current: 0, total: targetCount });
    setLogs([`> Starting TitanX EVM Login & Sync for ${targetCount} wallet(s)...`]);
    try {
      await streamTitanXLoginSync(
        slug,
        {
          profile_ids: selectedIds.length ? selectedIds : null,
          referral_code: referralInput.trim(),
          force_relogin: forceRelogin,
        },
        (ev) => {
          if (ev.type === "start") {
            setProgress({ current: 0, total: ev.total || 0 });
          } else if (ev.type === "progress") {
            setLogs((p) => [...p, `Logging in ${ev.profile_name} (${ev.index}/${ev.total})...`]);
          } else if (ev.type === "result") {
            setProgress((p) => ({ ...p, current: p.current + 1 }));
            if (ev.status === "Success") {
              const refTag = ev.newly_bound
                ? ` · Ref bound (${ev.code_used})`
                : ev.code_used
                ? ` · Ref: ${ev.code_used}`
                : "";
              setLogs((p) => [
                ...p,
                `[${ev.profile_name}] OK (${ev.fresh_login ? "new session" : "cached"}) · Bal $${Number(
                  ev.balance_usdcx || 0
                ).toFixed(2)} · Vol $${Number(ev.total_volume || 0).toLocaleString()} · ${ev.points_total || 0} pts${refTag}`,
              ]);
            } else if (ev.status === "NeedsOnboard") {
              setLogs((p) => [...p, `[${ev.profile_name}] NEEDS ONBOARD (${ev.reason})`]);
            } else {
              setLogs((p) => [...p, `[${ev.profile_name}] FAILED: ${ev.error || ev.reason || "Error"}`]);
            }
          } else if (ev.type === "done") {
            setLogs((p) => [
              ...p,
              `✓ Login/Sync done -> OK: ${ev.success} | Needs Onboard: ${ev.skipped} | Failed: ${ev.failed}`,
            ]);
          } else if (ev.type === "error") {
            setLogs((p) => [...p, `! Error: ${ev.detail}`]);
          }
        }
      );
      await onReload();
    } catch (err) {
      setLogs((p) => [...p, `! Error: ${err instanceof Error ? err.message : "Login failed"}`]);
    } finally {
      setRunningMode(null);
    }
  }

  async function handleRunTrade() {
    if (!accounts.length || !markets.length) return;
    setRunningMode("trade");
    setProgress({ current: 0, total: targetCount });
    setLogs([
      `> Starting TitanX Auto-Trade (${markets.join(", ")}) on ${targetCount} wallet(s)...`,
    ]);
    try {
      await streamTitanXTrade(
        slug,
        {
          profile_ids: selectedIds.length ? selectedIds : null,
          referral_code: referralInput.trim(),
          markets,
          min_leverage: minLeverage,
          max_leverage: maxLeverage,
          size_pct_min: sizePctMin,
          size_pct_max: sizePctMax,
          min_hold_sec: minHoldSec,
          max_hold_sec: maxHoldSec,
          trades_per_wallet: tradesPerWallet,
          daily_volume_target: dailyVolumeTarget,
          min_balance_usdcx: minBalanceUsdcx,
          slippage_bps: slippageBps,
          min_wallet_delay_sec: minWalletDelaySec,
          max_wallet_delay_sec: maxWalletDelaySec,
          shuffled,
        },
        (ev) => {
          if (ev.type === "start") {
            setProgress({ current: 0, total: ev.total || 0 });
          } else if (ev.type === "progress") {
            setLogs((p) => [...p, `> Wallet ${ev.index}/${ev.total}: ${ev.profile_name}`]);
          } else if (ev.type === "trade") {
            if (ev.event === "trade_open") {
              setLogs((p) => [
                ...p,
                `  [${ev.profile_name}] OPEN #${ev.round} ${ev.market} ${ev.side?.toUpperCase()} ${ev.leverage}x · size ${ev.filled_size} @ $${ev.avg_price} (vol $${ev.volume_usdcx})`,
              ]);
            } else if (ev.event === "holding") {
              setLogs((p) => [
                ...p,
                `  [${ev.profile_name}] Holding ${ev.market} for ${ev.hold_sec}s...`,
              ]);
            } else if (ev.event === "trade_close" || ev.event === "cleanup_close") {
              setLogs((p) => [
                ...p,
                `  [${ev.profile_name}] CLOSE ${ev.market} ${ev.side?.toUpperCase()} · filled ${ev.filled_size} @ $${ev.avg_price} (vol $${ev.volume_usdcx})`,
              ]);
            } else if (ev.event === "stopped") {
              setLogs((p) => [...p, `  [${ev.profile_name}] Stopped: ${ev.reason}`]);
            }
          } else if (ev.type === "result") {
            setProgress((p) => ({ ...p, current: p.current + 1 }));
            if (ev.status === "Success") {
              setLogs((p) => [
                ...p,
                `[${ev.profile_name}] COMPLETE · Session Vol $${Number(ev.wallet_volume || 0).toLocaleString()} · Daily Vol $${Number(ev.daily_volume || 0).toLocaleString()} · Bal $${Number(ev.balance_usdcx || 0).toFixed(2)} · ${ev.points_total || 0} pts`,
              ]);
            } else if (ev.status === "NeedsOnboard" || ev.status === "Skipped") {
              setLogs((p) => [...p, `[${ev.profile_name}] SKIPPED (${ev.reason})`]);
            } else {
              setLogs((p) => [...p, `[${ev.profile_name}] FAILED: ${ev.error || "Error"}`]);
            }
          } else if (ev.type === "done") {
            setLogs((p) => [
              ...p,
              `✓ Trade batch finished -> Traded: ${ev.success} | Skipped: ${ev.skipped} | Failed: ${ev.failed}`,
            ]);
          } else if (ev.type === "error") {
            setLogs((p) => [...p, `! Error: ${ev.detail}`]);
          }
        }
      );
      await onReload();
    } catch (err) {
      setLogs((p) => [...p, `! Trade error: ${err instanceof Error ? err.message : "Failed"}`]);
    } finally {
      setRunningMode(null);
    }
  }

  async function handleCloseAll() {
    if (!accounts.length) return;
    setRunningMode("close");
    setProgress({ current: 0, total: targetCount });
    setLogs([`> Closing open positions across ${targetCount} wallet(s)...`]);
    try {
      await streamTitanXCloseAll(
        slug,
        {
          profile_ids: selectedIds.length ? selectedIds : null,
          slippage_bps: Math.max(slippageBps, 100),
        },
        (ev) => {
          if (ev.type === "start") {
            setProgress({ current: 0, total: ev.total || 0 });
          } else if (ev.type === "progress") {
            setLogs((p) => [...p, `Checking positions for ${ev.profile_name}...`]);
          } else if (ev.type === "result") {
            setProgress((p) => ({ ...p, current: p.current + 1 }));
            if (ev.status === "Success") {
              setLogs((p) => [
                ...p,
                `[${ev.profile_name}] Closed ${ev.closed_positions} position(s) · Bal $${Number(
                  ev.balance_usdcx || 0
                ).toFixed(2)}`,
              ]);
            } else if (ev.status === "Skipped") {
              setLogs((p) => [...p, `[${ev.profile_name}] ${ev.reason}`]);
            } else {
              setLogs((p) => [...p, `[${ev.profile_name}] FAILED: ${ev.error}`]);
            }
          } else if (ev.type === "done") {
            setLogs((p) => [
              ...p,
              `✓ Close-all done -> Closed: ${ev.success} | Flat/Skipped: ${ev.skipped} | Failed: ${ev.failed}`,
            ]);
          } else if (ev.type === "error") {
            setLogs((p) => [...p, `! Error: ${ev.detail}`]);
          }
        }
      );
      await onReload();
    } catch (err) {
      setLogs((p) => [...p, `! Close error: ${err instanceof Error ? err.message : "Failed"}`]);
    } finally {
      setRunningMode(null);
    }
  }

  const loggedInCount = accounts.filter((a) => a.session_active).length;
  const tradedTodayCount = accounts.filter((a) => a.traded_today).length;

  return (
    <main className="hub-main">
      <Link href="/projects" className="hub-muted inline-flex items-center gap-2 hover:text-white">
        <ArrowLeft size={14} /> Projects
      </Link>

      <header className="hub-head">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-black p-2">
            <ProjectLogo slug={slug} adapter={project?.adapter} name={project?.name || "Titan X Testnet"} />
          </div>
          <div>
            <h1 className="hub-title">{project?.name || "Titan X Testnet"}</h1>
            <p className="hub-muted mt-1">
              {project?.chain || "Canton Testnet"} · {loggedInCount}/{accounts.length} logged in ·{" "}
              {tradedTodayCount} traded today · {project?.total_score ?? 0} pts
            </p>
          </div>
        </div>
        <button className="hub-btn" disabled={busy} onClick={onOpenImport}>
          <Plus size={16} /> Add profiles
        </button>
      </header>

      {/* Isolated TitanX KPI Strip */}
      <div className="grid grid-cols-2 gap-[1px] overflow-hidden rounded-xl border border-zinc-800/60 bg-zinc-900/60 sm:grid-cols-4">
        <KpiBox label="Today Volume" value={fmtUsd(project?.daily_volume)} />
        <KpiBox label="Total Volume" value={fmtUsd(project?.total_volume)} />
        <KpiBox label="Total Balance" value={`${Number(project?.total_balance_usdcx || 0).toFixed(2)} USDCX`} />
        <KpiBox label="TitanX Points" value={`${project?.total_score ?? 0} pts`} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}

      {/* Login, Referral & Trade Execution Controls */}
      <section className="hub-card space-y-4 p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex-1 space-y-1.5">
            <label className="block font-[family-name:var(--font-mono)] text-[11px] uppercase tracking-wider text-zinc-400">
              Referral Link or Code (auto-binds unbound wallets on login)
            </label>
            <input
              type="text"
              className="hub-field w-full"
              placeholder="e.g. https://testnet.titanx.cc/?ref=SOHAN269 or sohan269"
              value={referralInput}
              disabled={busy}
              onChange={(e) => setReferralInput(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={forceRelogin}
              disabled={busy}
              onChange={(e) => setForceRelogin(e.target.checked)}
            />
            Force fresh EVM login
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="hub-btn"
              disabled={busy || !accounts.length}
              onClick={handleLoginSync}
            >
              {runningMode === "login" ? (
                <RefreshCw size={15} className="animate-spin" />
              ) : (
                <LogIn size={15} />
              )}
              {runningMode === "login"
                ? "Logging in..."
                : selectedIds.length
                ? `Login & Sync (${selectedIds.length})`
                : `Login & Sync All (${accounts.length})`}
            </button>
            <button
              type="button"
              className="hub-btn text-amber-200 hover:border-amber-500/40"
              disabled={busy || !accounts.length}
              onClick={handleCloseAll}
            >
              <ShieldAlert size={15} />
              {runningMode === "close" ? "Closing..." : "Close Open Pos"}
            </button>
          </div>
        </div>

        <div className="border-t border-zinc-800/60 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="font-[family-name:var(--font-mono)] text-[11px] uppercase tracking-wider text-zinc-400">
              Randomized Volume Strategy (Max Available Sizing)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_MARKETS.map((mkt) => {
                const active = markets.includes(mkt);
                return (
                  <button
                    key={mkt}
                    type="button"
                    disabled={busy}
                    onClick={() => toggleMarket(mkt)}
                    className={`rounded-lg border px-2.5 py-1 font-[family-name:var(--font-mono)] text-[11px] transition ${
                      active
                        ? "border-white/60 bg-white text-black font-semibold"
                        : "border-zinc-800 bg-black text-zinc-400 hover:text-white"
                    }`}
                  >
                    {mkt.replace("-USDCX", "")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <NumberField
              label="Min Lev"
              value={minLeverage}
              min={1}
              max={20}
              disabled={busy}
              onChange={setMinLeverage}
            />
            <NumberField
              label="Max Lev"
              value={maxLeverage}
              min={1}
              max={20}
              disabled={busy}
              onChange={setMaxLeverage}
            />
            <NumberField
              label="Min Size %"
              value={sizePctMin}
              min={5}
              max={99}
              disabled={busy}
              onChange={setSizePctMin}
            />
            <NumberField
              label="Max Size %"
              value={sizePctMax}
              min={5}
              max={99}
              disabled={busy}
              onChange={setSizePctMax}
            />
            <NumberField
              label="Min Hold (s)"
              value={minHoldSec}
              min={0}
              max={3600}
              disabled={busy}
              onChange={setMinHoldSec}
            />
            <NumberField
              label="Max Hold (s)"
              value={maxHoldSec}
              min={0}
              max={3600}
              disabled={busy}
              onChange={setMaxHoldSec}
            />
            <NumberField
              label="Trades / Wallet"
              value={tradesPerWallet}
              min={1}
              max={50}
              disabled={busy}
              onChange={setTradesPerWallet}
            />
            <NumberField
              label="Daily Target $"
              value={dailyVolumeTarget}
              min={0}
              step={1000}
              disabled={busy}
              onChange={setDailyVolumeTarget}
            />
            <NumberField
              label="Min Bal (USDCX)"
              value={minBalanceUsdcx}
              min={0}
              step={5}
              disabled={busy}
              onChange={setMinBalanceUsdcx}
            />
            <NumberField
              label="Slippage (bps)"
              value={slippageBps}
              min={5}
              max={500}
              disabled={busy}
              onChange={setSlippageBps}
            />
            <NumberField
              label="Min Delay (s)"
              value={minWalletDelaySec}
              min={0}
              step={0.5}
              disabled={busy}
              onChange={setMinWalletDelaySec}
            />
            <NumberField
              label="Max Delay (s)"
              value={maxWalletDelaySec}
              min={0}
              step={0.5}
              disabled={busy}
              onChange={setMaxWalletDelaySec}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={shuffled}
                disabled={busy}
                onChange={(e) => setShuffled(e.target.checked)}
              />
              Shuffle wallet execution order
            </label>
            <button
              type="button"
              className="hub-btn hub-primary"
              disabled={busy || !accounts.length}
              onClick={handleRunTrade}
            >
              <Play size={15} />
              {runningMode === "trade"
                ? "Auto-Trading..."
                : selectedIds.length
                ? `Run Auto-Trade (${selectedIds.length})`
                : `Run Auto-Trade All (${accounts.length})`}
            </button>
          </div>
        </div>
      </section>

      <RunPanel lines={logs} progress={progress} busy={busy} close={() => setLogs([])} />

      {/* Shared Saved Chrome Profiles Table */}
      <section className="hub-card">
        <div className="hub-head p-4">
          <input
            aria-label="Search profiles"
            placeholder="Search name, Chrome dir, wallet or referral"
            className="hub-field w-full sm:w-72"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCheckedIds(new Set());
            }}
          />
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter TitanX wallets"
              className="hub-field"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as typeof filter);
                setCheckedIds(new Set());
              }}
            >
              <option value="all">All ({accounts.length})</option>
              <option value="active">Logged in ({loggedInCount})</option>
              <option value="traded">Traded today ({tradedTodayCount})</option>
              <option value="open_pos">
                Open position ({accounts.filter((a) => (a.open_positions_count || 0) > 0).length})
              </option>
              <option value="onboard">
                Needs onboard ({accounts.filter((a) => a.needs_onboard).length})
              </option>
            </select>
            <select
              aria-label="Sort TitanX wallets"
              className="hub-field"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            >
              <option value="name">Name A–Z</option>
              <option value="volume">Highest volume</option>
              <option value="points">Highest points</option>
              <option value="balance">Highest balance</option>
            </select>
          </div>
        </div>

        <div className="hub-row hub-head hub-muted">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              disabled={!filteredAccounts.length || busy}
              checked={
                !!filteredAccounts.length &&
                filteredAccounts.every((a) => checkedIds.has(a.id))
              }
              onChange={toggleAllVisible}
            />
            Select visible ({filteredAccounts.length})
          </label>
          {selectedIds.length ? (
            <button onClick={() => setCheckedIds(new Set())}>Clear selection</button>
          ) : (
            <Link href="/profiles">Manage profiles</Link>
          )}
        </div>

        {filteredAccounts.map((a) => (
          <div key={a.id} className="hub-row flex flex-wrap items-center gap-3">
            <input
              type="checkbox"
              disabled={busy}
              aria-label={`Select ${a.profile_name}`}
              checked={checkedIds.has(a.id)}
              onChange={() => toggleCheckbox(a.id)}
            />
            <button
              disabled={busy}
              className="min-w-0 flex-1 text-left hover:text-indigo-300"
              onClick={() => onSelectProfile(a.id)}
            >
              <div className="flex items-center gap-2">
                <span className="truncate font-medium text-white">{a.profile_name}</span>
                {a.chrome_dir && (
                  <span className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                    {a.chrome_dir}
                  </span>
                )}
              </div>
              <div className="hub-muted flex flex-wrap items-center gap-2 font-mono">
                <span>{shortAddr(a.metamask_address)}</span>
                {a.code_used && (
                  <span className="text-indigo-300">ref:{a.code_used}</span>
                )}
                {(a.open_positions_count || 0) > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Activity size={11} /> {a.open_positions_count} open
                  </span>
                )}
              </div>
            </button>

            <div className="hidden w-28 text-right font-[family-name:var(--font-mono)] text-xs sm:block">
              <div className="text-white">{Number(a.balance_usdcx || 0).toFixed(2)}</div>
              <div className="text-[10px] text-zinc-500">USDCX</div>
            </div>

            <div className="hidden w-32 text-right font-[family-name:var(--font-mono)] text-xs md:block">
              <div className="text-white">{fmtUsd(a.daily_volume)} today</div>
              <div className="text-[10px] text-zinc-500">{fmtUsd(a.total_volume)} total</div>
            </div>

            <div className="w-24 text-right">
              <div className="font-[family-name:var(--font-mono)] text-xs font-semibold text-white">
                {a.total_score} pts
              </div>
              <div className="mt-0.5 text-[11px]">
                {a.needs_onboard ? (
                  <span className="text-amber-300">Needs onboard</span>
                ) : a.session_active ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <KeyRound size={10} /> Session OK
                  </span>
                ) : (
                  <span className="text-zinc-400">Not logged in</span>
                )}
              </div>
            </div>

            <button
              className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-rose-300 hover:bg-rose-400/10"
              disabled={busy}
              aria-label={`Delete ${a.profile_name}`}
              onClick={() => onDeleteProfile(a)}
            >
              <Trash2 size={16} />
              <span className="hidden sm:inline">Delete</span>
            </button>
          </div>
        ))}

        {!filteredAccounts.length && (
          <p className="hub-empty">
            {accounts.length
              ? "No matching profiles."
              : "Import Chrome profiles or add a MetaMask wallet & key to start."}
          </p>
        )}
      </section>

      <div className="hub-head hub-muted">
        <Link href="/profiles?view=incomplete">Review incomplete profiles</Link>
        <Link href={`/history?project=${encodeURIComponent(slug)}`}>
          View Titan X history →
        </Link>
      </div>
    </main>
  );
}

function KpiBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[#050505]/95 px-4 py-3">
      <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div className="mt-1 truncate font-[family-name:var(--font-mono)] text-sm font-bold text-white sm:text-base">
        {value}
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="block font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
        {label}
      </span>
      <input
        type="number"
        className="hub-field w-full"
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (!Number.isNaN(parsed)) onChange(parsed);
        }}
      />
    </label>
  );
}
