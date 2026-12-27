"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarCheck,
  Clock,
  Cpu,
  KeyRound,
  Link2Off,
  Play,
  RefreshCw,
  Square,
  Zap,
} from "lucide-react";

import {
  exchangeKinPkceCode,
  fetchKinBalance,
  fetchKinOidcConfig,
  fetchKinStatus,
  KinOidcConfigResponse,
  KinStatusResponse,
  linkKinSession,
  startKinMining,
  stopKinMining,
  triggerKinCheckin,
  unlinkKinSession,
} from "@/lib/api";
import { ProjectLogo } from "@/components/ProjectLogo";

const PKCE_VERIFIER_KEY = "kin_pkce_code_verifier";
const PKCE_STATE_KEY = "kin_pkce_state";
const PKCE_REDIRECT_KEY = "kin_pkce_redirect_uri";

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifierBytes = new Uint8Array(32);
  const stateBytes = new Uint8Array(16);
  crypto.getRandomValues(verifierBytes);
  crypto.getRandomValues(stateBytes);
  const verifier = base64UrlEncode(verifierBytes);
  const state = base64UrlEncode(stateBytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge, state };
}

function formatCountdown(totalSec: number): string {
  if (totalSec <= 0) return "Ready now";
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function KinMinerDashboard() {
  const [status, setStatus] = useState<KinStatusResponse | null>(null);
  const [oidcConfig, setOidcConfig] = useState<KinOidcConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [refreshTokenInput, setRefreshTokenInput] = useState("");
  const [labelInput, setLabelInput] = useState("");
  const [autoMint, setAutoMint] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [tickSec, setTickSec] = useState(0);

  const loadStatus = useCallback(async (withLiveBalance = false) => {
    setRefreshing(true);
    try {
      const s = await fetchKinStatus(false);
      setStatus(s);
      setTickSec(s.nextMintInSeconds || 0);
      if (withLiveBalance && s.linked) {
        const b = await fetchKinBalance();
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                balance: b.balance,
                miningRate: b.miningRate,
                isMining: b.isMining,
                lastSyncedAt: b.syncedAt || prev.lastSyncedAt,
                lastError: b.error || "",
              }
            : prev
        );
      }
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to load Kin ID status.",
      });
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  // Initial fetch + auto-refresh every 30 seconds
  useEffect(() => {
    void loadStatus(true);
    const poll = window.setInterval(() => {
      void loadStatus(true);
    }, 30_000);
    return () => window.clearInterval(poll);
  }, [loadStatus]);

  // Live 1-second local countdown between polls
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTickSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Fetch OIDC config and handle PKCE redirect callback (?code=...&state=...)
  useEffect(() => {
    fetchKinOidcConfig()
      .then((cfg) => setOidcConfig(cfg))
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const returnedState = params.get("state");
    if (!code) return;

    const savedState = sessionStorage.getItem(PKCE_STATE_KEY);
    const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
    const redirectUri = sessionStorage.getItem(PKCE_REDIRECT_KEY) || undefined;
    sessionStorage.removeItem(PKCE_STATE_KEY);
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    sessionStorage.removeItem(PKCE_REDIRECT_KEY);
    window.history.replaceState(null, "", "/project?slug=kin-id");

    if (!verifier || (savedState && returnedState !== savedState)) {
      setNotice({ type: "err", text: "Kin ID OAuth state mismatch. Please try connecting again." });
      return;
    }

    setBusyAction("oidc");
    setNotice(null);
    exchangeKinPkceCode({ code, code_verifier: verifier, redirect_uri: redirectUri })
      .then((res) => {
        setStatus(res);
        setTickSec(res.nextMintInSeconds || 0);
        setNotice({ type: "ok", text: "Connected with Kin ID via Logto OIDC (PKCE)." });
      })
      .catch((err) => {
        setNotice({
          type: "err",
          text: err instanceof Error ? err.message : "Failed to complete Kin ID OIDC login.",
        });
      })
      .finally(() => setBusyAction(null));
  }, []);

  async function handleConnectOidc() {
    if (!oidcConfig?.enabled || !oidcConfig.clientId) return;
    setBusyAction("oidc");
    setNotice(null);
    try {
      const { verifier, challenge, state } = await generatePkcePair();
      const redirectUri = oidcConfig.redirectUri || `${window.location.origin}/project?slug=kin-id`;
      sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
      sessionStorage.setItem(PKCE_STATE_KEY, state);
      sessionStorage.setItem(PKCE_REDIRECT_KEY, redirectUri);

      const authUrl = new URL(oidcConfig.authorizationEndpoint);
      authUrl.searchParams.set("client_id", oidcConfig.clientId);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("scope", oidcConfig.scopes || "openid profile email offline_access");
      authUrl.searchParams.set("code_challenge", challenge);
      authUrl.searchParams.set("code_challenge_method", "S256");
      authUrl.searchParams.set("state", state);
      if (oidcConfig.resource) {
        authUrl.searchParams.set("resource", oidcConfig.resource);
      }
      authUrl.searchParams.set("prompt", "consent");
      window.location.assign(authUrl.toString());
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Could not start Kin ID PKCE login.",
      });
      setBusyAction(null);
    }
  }

  async function handleLinkSession(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setBusyAction("link");
    setNotice(null);
    try {
      const res = await linkKinSession({
        session_token: tokenInput.trim(),
        refresh_token: refreshTokenInput.trim() || undefined,
        account_label: labelInput.trim(),
        auto_mint_enabled: autoMint,
      });
      setTokenInput("");
      setRefreshTokenInput("");
      setStatus(res);
      setTickSec(res.nextMintInSeconds || 0);
      setNotice({ type: "ok", text: "Kin ID session verified and encrypted in vault." });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to verify Kin ID session.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUnlink() {
    if (!window.confirm("Remove stored Kin ID session token and pause 6-hour auto-minting?")) return;
    setBusyAction("unlink");
    setNotice(null);
    try {
      const res = await unlinkKinSession();
      setStatus(res);
      setTickSec(0);
      setNotice({ type: "ok", text: "Kin ID session removed." });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to unlink session.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAction(kind: "start" | "stop" | "checkin") {
    setBusyAction(kind);
    setNotice(null);
    try {
      const fn =
        kind === "start" ? startKinMining : kind === "stop" ? stopKinMining : triggerKinCheckin;
      const res = await fn();
      setStatus(res.status);
      setTickSec(res.status.nextMintInSeconds || 0);
      setNotice({
        type: "ok",
        text:
          kind === "start"
            ? "Mining cycle started on api.kinidentity.com."
            : kind === "stop"
              ? "Mining cycle shared / stopped and balance synced."
              : "Daily check-in submitted to Kin ID.",
      });
    } catch (err) {
      setNotice({
        type: "err",
        text: err instanceof Error ? err.message : "Action failed.",
      });
      void loadStatus(false);
    } finally {
      setBusyAction(null);
    }
  }

  const linked = Boolean(status?.linked);
  const isMining = Boolean(status?.isMining);
  const busy = Boolean(busyAction);

  return (
    <main className="hub-main">
      <Link href="/projects" className="hub-muted inline-flex items-center gap-2 hover:text-white">
        <ArrowLeft size={14} /> Projects
      </Link>

      {/* Header */}
      <header className="hub-head">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800/80 bg-black p-2">
            <ProjectLogo slug="kin-id" adapter="kin" name="Kin ID" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="hub-title">Kin ID</h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase tracking-wider ${
                  !linked
                    ? "border-zinc-700 bg-zinc-900 text-zinc-400"
                    : isMining
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    !linked
                      ? "bg-zinc-500"
                      : isMining
                        ? "animate-pulse bg-emerald-400"
                        : "bg-amber-400"
                  }`}
                />
                {!linked ? "Not Linked" : isMining ? "Mining Active" : "Idle"}
              </span>
            </div>
            <p className="hub-muted mt-1">
              Kin Identity (com.kin.id) · 6-hour auto-mint cycle · Auto-refreshes every 30s
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => loadStatus(true)}
          disabled={refreshing || loading}
          className="hub-btn"
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          {refreshing ? "Syncing..." : "Refresh"}
        </button>
      </header>

      {notice && (
        <div
          role={notice.type === "err" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-2.5 text-xs ${
            notice.type === "err"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
              : "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      {status?.lastError && !notice && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          Last sync warning: {status.lastError}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5">
          <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
            <span>Available KIN Balance</span>
            <Zap className="h-3.5 w-3.5 text-zinc-400" />
          </div>
          <div className="mt-2 font-[family-name:var(--font-mono)] text-2xl font-bold text-white">
            {loading ? "—" : Number(status?.balance ?? 0).toLocaleString(undefined, { maximumFractionDigits: 4 })}
            <span className="ml-1.5 text-xs font-medium text-zinc-500">KIN</span>
          </div>
          <div className="mt-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
            {status?.lastSyncedAt
              ? `Synced ${new Date(status.lastSyncedAt).toLocaleTimeString()}`
              : "Waiting for sync"}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5">
          <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
            <span>Mining Rate</span>
            <Cpu className="h-3.5 w-3.5 text-zinc-400" />
          </div>
          <div className="mt-2 font-[family-name:var(--font-mono)] text-2xl font-bold text-white">
            {status?.miningRate != null ? `${status.miningRate}` : "—"}
            <span className="ml-1.5 text-xs font-medium text-zinc-500">KIN/hr</span>
          </div>
          <div className="mt-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
            {status?.miningRate != null
              ? "Live rate from Kin ID stats"
              : "Rate not yet reported by API"}
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5">
          <div className="flex items-center justify-between font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
            <span>{isMining ? "Next Share / Stop" : "Next Mint"}</span>
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
          </div>
          <div className="mt-2 font-[family-name:var(--font-mono)] text-2xl font-bold text-white">
            {!linked ? "—" : formatCountdown(tickSec)}
          </div>
          <div className="mt-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
            Cycle: {status?.cycleHours ?? 6}h · Auto-mint{" "}
            {status?.autoMintEnabled ? "ON" : "OFF"}
          </div>
        </div>
      </div>

      {/* Manual Controls */}
      <section className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Mining Controls</h2>
            <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
              Server-side proxy to api.kinidentity.com · Session headers stay hidden
            </p>
          </div>
          {status?.lastMinedAt && (
            <span className="font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
              Last mint: {new Date(status.lastMinedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={!linked || busy}
            onClick={() => handleAction("start")}
            className="hub-btn hub-primary"
          >
            <Play size={14} />
            {busyAction === "start" ? "Starting..." : "Force Start Mining"}
          </button>

          <button
            type="button"
            disabled={!linked || busy}
            onClick={() => handleAction("stop")}
            className="hub-btn"
          >
            <Square size={13} />
            {busyAction === "stop" ? "Stopping..." : "Share / Stop Mining"}
          </button>

          <button
            type="button"
            disabled={!linked || busy}
            onClick={() => handleAction("checkin")}
            className="hub-btn"
          >
            <CalendarCheck size={14} />
            {busyAction === "checkin" ? "Checking in..." : "Daily Check-in"}
          </button>
        </div>
      </section>

      {/* Write-Only Kin ID Session Linker */}
      <section className="rounded-2xl border border-zinc-800/70 bg-[#050505]/95 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">
              {linked ? `Linked Session: ${status?.accountLabel || "Kin ID"}` : "Link Kin ID Session"}
            </h2>
          </div>
          {linked && (
            <button
              type="button"
              onClick={handleUnlink}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
            >
              <Link2Off size={13} />
              Unlink
            </button>
          )}
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-black/70 p-3.5">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">
              Logto OIDC (PKCE · S256)
            </div>
            <div className="mt-0.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
              {oidcConfig?.enabled
                ? `Ready · Redirect: ${oidcConfig.redirectUri}`
                : "Set KIN_OIDC_CLIENT_ID on Render after Kin registers sassyprojecthub.web.app"}
            </div>
          </div>
          <button
            type="button"
            onClick={handleConnectOidc}
            disabled={!oidcConfig?.enabled || busy}
            className="hub-btn hub-primary shrink-0 text-xs"
          >
            {busyAction === "oidc"
              ? "Connecting..."
              : oidcConfig?.enabled
                ? "Connect with Kin ID"
                : "Connect with Kin ID (Awaiting Client ID)"}
          </button>
        </div>

        {linked && (
          <div className="mb-3 flex flex-wrap gap-3 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
            <span>
              Refresh token:{" "}
              <strong className={status?.hasRefreshToken ? "text-emerald-300" : "text-zinc-500"}>
                {status?.hasRefreshToken ? "Saved (AES-256-GCM)" : "None"}
              </strong>
            </span>
            {status?.tokenExpiresAt && (
              <span>
                Expires: <strong className="text-zinc-200">{new Date(status.tokenExpiresAt).toLocaleString()}</strong>
              </span>
            )}
          </div>
        )}

        <p className="mb-3 text-xs leading-relaxed text-zinc-400">
          Temporary bridge while awaiting a Logto <code className="text-zinc-200">client_id</code>:
          paste your Kin ID Bearer token or session cookie below (verified live, encrypted
          write-only with AES-256-GCM, and never displayed again).
        </p>

        <form onSubmit={handleLinkSession} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="password"
              autoComplete="new-password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={linked ? "Paste new token to rotate..." : "Paste Kin ID Bearer token or cookie"}
              className="hub-field w-full font-[family-name:var(--font-mono)] text-xs"
            />
            <input
              type="password"
              autoComplete="new-password"
              value={refreshTokenInput}
              onChange={(e) => setRefreshTokenInput(e.target.value)}
              placeholder="Refresh token (optional, encrypted)"
              className="hub-field w-full font-[family-name:var(--font-mono)] text-xs"
            />
          </div>
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder="Account label (optional)"
            className="hub-field w-full text-xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={autoMint}
                onChange={(e) => setAutoMint(e.target.checked)}
              />
              Enable hourly cron check (6-hour auto-mint cycle)
            </label>

            <button
              type="submit"
              disabled={busy || !tokenInput.trim()}
              className="hub-btn hub-primary text-xs"
            >
              {busyAction === "link" ? "Verifying..." : linked ? "Update Session" : "Verify & Link Session"}
            </button>
          </div>
        </form>
      </section>

      <div className="hub-head hub-muted">
        <span>Auto-mint endpoint: POST /api/cron/kin-auto-mint (X-Cron-Secret)</span>
        <Link href="/history?project=kin-id" className="hover:text-white">
          View Kin ID history →
        </Link>
      </div>
    </main>
  );
}
