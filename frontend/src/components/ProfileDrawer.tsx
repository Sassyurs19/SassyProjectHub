"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  Trash2,
  X,
  Zap,
} from "lucide-react";

import {
  AccountRow,
  deleteProfile,
  deleteProfileKey,
  updateProfile,
  WalletBalanceEntry,
} from "@/lib/api";

interface ProfileDrawerProps {
  account: AccountRow | null;
  projectName: string;
  balance?: WalletBalanceEntry | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onBuzzSingle?: (profileId: string) => Promise<void>;
  buzzingId?: string | null;
}

export function ProfileDrawer({
  account,
  projectName,
  balance,
  onClose,
  onSaved,
  onBuzzSingle,
  buzzingId,
}: ProfileDrawerProps) {
  const [profileName, setProfileName] = useState("");
  const [chromeDir, setChromeDir] = useState("");
  const [email, setEmail] = useState("");
  const [discordName, setDiscordName] = useState("");
  const [twitterName, setTwitterName] = useState("");
  const [metamaskAddress, setMetamaskAddress] = useState("");
  const [phantomAddress, setPhantomAddress] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [autoDeriveAddress, setAutoDeriveAddress] = useState(false);

  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (!account) return;
    setProfileName(account.profile_name || "");
    setChromeDir(account.chrome_dir || "");
    setEmail(account.email || "");
    setDiscordName(account.discord_name || "");
    setTwitterName(account.twitter_name || "");
    setMetamaskAddress(account.metamask_address || "");
    setPhantomAddress(account.phantom_address || "");
    setPrivateKey("");
    setAutoDeriveAddress(false);
    setMessage(null);
  }, [account]);

  if (!account) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!account) return;
    setSaving(true);
    setMessage(null);
    try {
      await updateProfile(account.id, {
        profile_name: profileName,
        chrome_dir: chromeDir,
        email,
        discord_name: discordName,
        twitter_name: twitterName,
        metamask_address: metamaskAddress,
        phantom_address: phantomAddress,
        ...(privateKey.trim()
          ? { private_key: privateKey.trim(), auto_derive_address: autoDeriveAddress }
          : {}),
      });
      setPrivateKey("");
      setMessage({ type: "ok", text: "Profile & encrypted vault updated." });
      await onSaved();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to save profile.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveKey() {
    if (!account) return;
    setSaving(true);
    setMessage(null);
    try {
      await deleteProfileKey(account.id);
      setMessage({ type: "ok", text: "Stored private key deleted." });
      await onSaved();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to delete key.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProfile() {
    if (!account) return;
    if (!window.confirm(`Delete profile "${account.profile_name}" and its stored key from ALL projects? Make sure you have a separate backup. History will remain.`)) {
      return;
    }
    setSaving(true);
    try {
      await deleteProfile(account.id);
      await onSaved();
      onClose();
    } catch (err) {
      setMessage({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to delete profile.",
      });
    } finally {
      setSaving(false);
    }
  }

  function copyValue(label: string, val: string) {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1500);
  }

  const isBuzzingThis = buzzingId === account.id;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-lg flex-col border-l border-zinc-800/60 bg-[#050505] shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800/60 px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-white">{account.profile_name}</h2>
              {account.chrome_dir && (
                <span className="rounded border border-zinc-800/60 bg-zinc-900 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300">
                  {account.chrome_dir}
                </span>
              )}
            </div>
            <p className="mt-0.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400">
              {projectName} · SCORE: <span className="text-white">{account.total_score}</span> · STREAK:{" "}
              <span className="text-white">{account.streak}D</span>
              {balance && (
                <>
                  {" "}· BAL: <span className="text-emerald-300">~${balance.total_usdt.toFixed(2)}</span>{" "}
                  <span className="text-zinc-500">({balance.bnb} BNB)</span>
                </>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900/60 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          {onBuzzSingle && (
            <div className="flex items-center justify-between rounded-xl border border-zinc-800/60 bg-zinc-950 p-4">
              <div>
                <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                  Today&apos;s Check-In Status
                </div>
                <div className="mt-1 flex items-center gap-2">
                  {account.checked_in_today ? (
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" /> Checked In ({account.region})
                    </span>
                  ) : (
                    <span className="text-sm font-semibold text-amber-300">
                      Pending Today ({account.region})
                    </span>
                  )}
                </div>
                {account.last_tx_hash && (
                  <a
                    href={`https://bscscan.com/tx/${account.last_tx_hash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300 underline decoration-zinc-600 hover:text-white"
                  >
                    View last tx on BscScan <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <button
                type="button"
                disabled={
                  account.checked_in_today ||
                  !account.has_private_key ||
                  !account.metamask_address ||
                  isBuzzingThis
                }
                onClick={() => onBuzzSingle(account.id)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Zap className="h-3.5 w-3.5" />
                {isBuzzingThis
                  ? "Buzzing..."
                  : account.checked_in_today
                  ? "Done"
                  : !account.metamask_address || !account.has_private_key
                  ? "Need 0x + Key"
                  : "Buzz Now"}
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Profile Name</label>
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Chrome Directory</label>
              <input
                value={chromeDir}
                onChange={(e) => setChromeDir(e.target.value)}
                placeholder="Profile 23"
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="profile.email@gmail.com"
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Discord Name</label>
              <input
                value={discordName}
                onChange={(e) => setDiscordName(e.target.value)}
                placeholder="username"
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-400">Twitter / X Name</label>
              <input
                value={twitterName}
                onChange={(e) => setTwitterName(e.target.value)}
                placeholder="@handle"
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-sm text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs text-zinc-400">MetaMask ID (EVM Address)</label>
              {metamaskAddress && (
                <button
                  type="button"
                  onClick={() => copyValue("mm", metamaskAddress)}
                  className="inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300 hover:text-white"
                >
                  <Copy className="h-3 w-3" />
                  {copiedField === "mm" ? "Copied!" : "Copy"}
                </button>
              )}
            </div>
            <input
              value={metamaskAddress}
              onChange={(e) => setMetamaskAddress(e.target.value)}
              placeholder="0x..."
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs text-zinc-400">Phantom Wallet ID (Solana)</label>
              {phantomAddress && (
                <button
                  type="button"
                  onClick={() => copyValue("ph", phantomAddress)}
                  className="inline-flex items-center gap-1 font-[family-name:var(--font-mono)] text-[11px] text-zinc-300 hover:text-white"
                >
                  <Copy className="h-3 w-3" />
                  {copiedField === "ph" ? "Copied!" : "Copy"}
                </button>
              )}
            </div>
            <input
              value={phantomAddress}
              onChange={(e) => setPhantomAddress(e.target.value)}
              placeholder="Solana public address..."
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
            />
          </div>

          {/* Write-Only Hidden Private Key */}
          <div
            className={`rounded-xl border p-4 ${
              account.has_private_key
                ? "border-emerald-500/40 bg-emerald-500/5"
                : "border-amber-500/35 bg-amber-500/5"
            }`}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                <Lock className="h-3.5 w-3.5" />
                Hidden Private Key (Write-Only)
              </span>
              {account.has_private_key ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
                  <KeyRound className="h-3 w-3" /> KEY SAVED
                </span>
              ) : (
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-amber-300">
                  MISSING KEY
                </span>
              )}
            </div>
            <input
              type="password"
              autoComplete="new-password"
              value={privateKey}
              onChange={(e) => setPrivateKey(e.target.value)}
              placeholder={
                account.has_private_key
                  ? "Enter new private key to replace (saved key is hidden)"
                  : "Paste 64-char EVM private key (encrypted, never shown)"
              }
              className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
            />
            {!metamaskAddress.trim() && (
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={autoDeriveAddress}
                  onChange={(e) => setAutoDeriveAddress(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-zinc-700 bg-black accent-white"
                />
                Auto-fill MetaMask public address (0x...) from this private key
              </label>
            )}
            <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
              <span>AES-256-GCM encrypted; used in memory only for Buzz.</span>
              {account.has_private_key && (
                <button
                  type="button"
                  onClick={handleRemoveKey}
                  disabled={saving}
                  className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" /> Clear Key
                </button>
              )}
            </div>
          </div>

          {message && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                message.type === "ok"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-300"
              }`}
            >
              {message.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={handleDeleteProfile}
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 px-3 py-2 text-xs text-rose-400 hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-zinc-800/60 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900/60"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-white px-5 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
