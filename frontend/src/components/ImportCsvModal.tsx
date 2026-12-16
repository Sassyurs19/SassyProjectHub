"use client";

import { useState } from "react";
import {
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Terminal,
  Upload,
  UserPlus,
  X,
} from "lucide-react";

import { createManualProfile, importProjectCsvs } from "@/lib/api";

interface ImportCsvModalProps {
  slug: string;
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
}

const WIN_POWERSHELL_CMD = `$localState = "$env:LOCALAPPDATA\\Google\\Chrome\\User Data\\Local State"
$json = Get-Content -Raw $localState | ConvertFrom-Json
$rows = $json.profile.info_cache.PSObject.Properties | ForEach-Object {
    [PSCustomObject]@{
        Profile   = $_.Value.name
        Directory = $_.Name
        Email     = $_.Value.user_name
    }
}
$desktop = [Environment]::GetFolderPath("Desktop")
$outDir = if ($desktop -and (Test-Path $desktop)) { $desktop } else { (Get-Location).Path }
$outFile = Join-Path $outDir "Chrome-Profiles.csv"
$rows | Export-Csv $outFile -NoTypeInformation -Encoding UTF8
Write-Host "Saved $($rows.Count) profiles to $outFile"`;

const MAC_CMD = `python3 -c 'import csv,json,os; d=json.load(open(os.path.expanduser("~/Library/Application Support/Google/Chrome/Local State")))["profile"]["info_cache"]; w=csv.writer(open(os.path.expanduser("~/Desktop/Chrome-Profiles.csv"),"w",newline="")); w.writerow(["Profile","Directory","Email"]); [w.writerow([v.get("name",""),k,v.get("user_name","")]) for k,v in d.items()]'`;

const WIN_DPAPI_CMD = `cd E:\\4dlabs-bot; python export_for_cloud_hub.py`;

export function ImportCsvModal({ slug, open, onClose, onImported }: ImportCsvModalProps) {
  const [tab, setTab] = useState<"csv" | "manual" | "command">("csv");

  // CSV tab
  const [chromeFile, setChromeFile] = useState<File | null>(null);
  const [privateKeysFile, setPrivateKeysFile] = useState<File | null>(null);
  const [metamaskFile, setMetamaskFile] = useState<File | null>(null);
  const [discordFile, setDiscordFile] = useState<File | null>(null);
  const [twitterFile, setTwitterFile] = useState<File | null>(null);
  const [autoDeriveCsv, setAutoDeriveCsv] = useState(false);
  const [csvResult, setCsvResult] = useState<{
    created: number;
    updated: number;
    keys_saved: number;
    key_errors: string[];
  } | null>(null);

  // Manual tab
  const [profileName, setProfileName] = useState("");
  const [chromeDir, setChromeDir] = useState("");
  const [email, setEmail] = useState("");
  const [discordName, setDiscordName] = useState("");
  const [twitterName, setTwitterName] = useState("");
  const [metamaskAddr, setMetamaskAddr] = useState("");
  const [phantomAddr, setPhantomAddr] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [autoDeriveManual, setAutoDeriveManual] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  if (!open) return null;

  async function handleCsvSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!chromeFile && !privateKeysFile) {
      setError("Upload Chrome-Profiles.csv / Master-Accounts.csv and/or Private-Keys.csv.");
      return;
    }
    setLoading(true);
    setError(null);
    setCsvResult(null);
    try {
      const res = await importProjectCsvs(slug, {
        chromeProfiles: chromeFile,
        privateKeysCsv: privateKeysFile,
        metamaskCsv: metamaskFile,
        discordCsv: discordFile,
        twitterCsv: twitterFile,
        autoDeriveAddress: autoDeriveCsv,
      });
      setCsvResult(res);
      setChromeFile(null);
      setPrivateKeysFile(null);
      setMetamaskFile(null);
      setDiscordFile(null);
      setTwitterFile(null);
      await onImported();
      if (res.key_errors.length === 0) {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV import failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!privateKey.trim() || (!metamaskAddr.trim() && !autoDeriveManual)) {
      setError("Enter a private key and a MetaMask address, or enable address derivation.");
      return;
    }
    if (!profileName.trim()) {
      setError("Profile Name is required.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await createManualProfile({
        profile_name: profileName.trim(),
        chrome_dir: chromeDir.trim(),
        email: email.trim(),
        discord_name: discordName.trim(),
        twitter_name: twitterName.trim(),
        metamask_address: metamaskAddr.trim(),
        phantom_address: phantomAddr.trim(),
        private_key: privateKey.trim(),
        auto_derive_address: autoDeriveManual,
        project_slug: slug,
      });
      setProfileName("");
      setChromeDir("");
      setEmail("");
      setDiscordName("");
      setTwitterName("");
      setMetamaskAddr("");
      setPhantomAddr("");
      setPrivateKey("");
      await onImported();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create profile.");
    } finally {
      setLoading(false);
    }
  }

  function copyCommand(id: string, text: string) {
    navigator.clipboard.writeText(text);
    setCopiedCmd(id);
    setTimeout(() => setCopiedCmd(null), 1500);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="sassy-scroll max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-zinc-800/60 bg-[#050505] p-4 shadow-2xl sm:max-h-[90vh] sm:rounded-2xl sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">Import CSV or Add Account</h3>
            <p className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
              CSV-only bulk import, manual single entry, or Chrome CSV command
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900/60 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="mb-5 grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-800/60 bg-zinc-950 p-1">
          <button
            type="button"
            onClick={() => {
              setTab("csv");
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
              tab === "csv" ? "bg-white text-black" : "text-zinc-400 hover:text-white"
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Upload CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("manual");
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
              tab === "manual" ? "bg-white text-black" : "text-zinc-400 hover:text-white"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Manual Entry
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("command");
              setError(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition ${
              tab === "command" ? "bg-white text-black" : "text-zinc-400 hover:text-white"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            No CSV? Cmd
          </button>
        </div>

        {tab === "csv" && (
          <form onSubmit={handleCsvSubmit} className="space-y-2.5">
            <FileInput
              label="Chrome-Profiles.csv or Master-Accounts.csv"
              hint="Columns: Profile, Directory, Email (or Master-Accounts columns)"
              file={chromeFile}
              onChange={setChromeFile}
            />
            <FileInput
              label="Private-Keys.csv"
              hint="Columns: Profile, PrivateKey (or Address, PrivateKey / EncryptedPrivateKey)"
              file={privateKeysFile}
              onChange={setPrivateKeysFile}
            />
            <FileInput
              label="MetaMask-Addresses.csv"
              hint="Optional if already inside Master-Accounts.csv"
              file={metamaskFile}
              onChange={setMetamaskFile}
            />
            <FileInput
              label="Discord-Accounts.csv"
              hint="Optional: Profile, Username"
              file={discordFile}
              onChange={setDiscordFile}
            />
            <FileInput
              label="X-Accounts.csv (Twitter)"
              hint="Optional: Profile, Username"
              file={twitterFile}
              onChange={setTwitterFile}
            />

            <div className="flex flex-wrap items-center gap-4 pt-1 font-[family-name:var(--font-mono)] text-[10px]">
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400" /> GREEN = UPLOADED
              </span>
              <span className="inline-flex items-center gap-1.5 text-zinc-500">
                <span className="h-2 w-2 rounded-full bg-zinc-600" /> GRAY = NOT UPLOADED
              </span>
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-zinc-950/90 px-3.5 py-2.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={autoDeriveCsv}
                onChange={(e) => setAutoDeriveCsv(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-700 bg-black accent-white"
              />
              <span>
                <span className="font-medium text-white">
                  Auto-fill MetaMask public address (0x...) from private key
                </span>
                <span className="mt-0.5 block text-[11px] text-zinc-500">
                  For remaining profiles without a public address yet, derive it from their private key.
                </span>
              </span>
            </label>

            {csvResult && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <div>
                  Imported: {csvResult.created} created · {csvResult.updated} updated ·{" "}
                  {csvResult.keys_saved} private key(s) encrypted.
                </div>
                {csvResult.key_errors.length > 0 && (
                  <div className="mt-1.5 space-y-2">
                    <div className="text-[11px] text-rose-300">
                      Key errors: {csvResult.key_errors.join(" | ")}
                    </div>
                    {csvResult.key_errors.some((e) => e.includes("DPAPI")) && (
                      <div className="rounded-lg bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                        <div className="font-semibold">
                          Windows DPAPI blobs cannot be decrypted on Render Linux.
                        </div>
                        <div className="mt-1 text-amber-100/80">
                          Run this on your Windows PC to export a temporary upload CSV, upload it
                          here, then press Enter to wipe it:
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 rounded bg-black/70 px-2.5 py-1.5 font-[family-name:var(--font-mono)] text-[10px] text-white">
                          <span className="truncate">{WIN_DPAPI_CMD}</span>
                          <button
                            type="button"
                            onClick={() => copyCommand("dpapi-err", WIN_DPAPI_CMD)}
                            className="shrink-0 rounded bg-zinc-800 px-2 py-0.5 text-[10px] hover:bg-zinc-700"
                          >
                            {copiedCmd === "dpapi-err" ? "Copied!" : "Copy"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-zinc-800/60 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-900/60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || (!chromeFile && !privateKeysFile)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-35"
              >
                <Upload className="h-3.5 w-3.5" />
                {loading ? "Importing..." : "Import CSV"}
              </button>
            </div>
          </form>
        )}

        {tab === "manual" && (
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Profile Name *</label>
                <input
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Backup 11"
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-xs text-white focus:border-zinc-800/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Chrome Dir</label>
                <input
                  value={chromeDir}
                  onChange={(e) => setChromeDir(e.target.value)}
                  placeholder="Profile 12"
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-xs text-white focus:border-zinc-800/60 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="account@gmail.com"
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-xs text-white focus:border-zinc-800/60 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Discord Name</label>
                <input
                  value={discordName}
                  onChange={(e) => setDiscordName(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-xs text-white focus:border-zinc-800/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Twitter / X</label>
                <input
                  value={twitterName}
                  onChange={(e) => setTwitterName(e.target.value)}
                  placeholder="@handle"
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 text-xs text-white focus:border-zinc-800/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">MetaMask ID (0x...)</label>
                <input
                  value={metamaskAddr}
                  onChange={(e) => setMetamaskAddr(e.target.value)}
                  placeholder="0x..."
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Phantom Wallet ID</label>
                <input
                  value={phantomAddr}
                  onChange={(e) => setPhantomAddr(e.target.value)}
                  placeholder="Solana address..."
                  className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">
                Private key (required, encrypted)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="Paste 64-char EVM private key (never displayed)"
                className="w-full rounded-lg border border-zinc-800/60 bg-black px-3 py-2 font-[family-name:var(--font-mono)] text-xs text-white focus:border-zinc-800/60 focus:outline-none"
              />
              {!metamaskAddr.trim() && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={autoDeriveManual}
                    onChange={(e) => setAutoDeriveManual(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-zinc-700 bg-black accent-white"
                  />
                  Auto-fill MetaMask public address (0x...) from this private key
                </label>
              )}
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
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
                disabled={loading}
                className="rounded-xl bg-white px-5 py-2 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-40"
              >
                {loading ? "Saving..." : "Create Profile"}
              </button>
            </div>
          </form>
        )}

        {tab === "command" && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-zinc-400">
              Don&apos;t have <code className="text-white">Chrome-Profiles.csv</code> yet? Run one of
              these commands on your computer to export your Chrome profiles, folders, and signed-in
              emails to your Desktop:
            </p>

            <div className="rounded-xl border border-zinc-800/60 bg-zinc-950 p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-white">
                  WINDOWS POWERSHELL
                </span>
                <button
                  type="button"
                  onClick={() => copyCommand("win", WIN_POWERSHELL_CMD)}
                  className="inline-flex items-center gap-1 rounded border border-zinc-800/60 px-2 py-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-300 hover:bg-zinc-900/60 hover:text-white"
                >
                  <Copy className="h-3 w-3" />
                  {copiedCmd === "win" ? "Copied!" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto font-[family-name:var(--font-mono)] text-[11px] leading-relaxed text-zinc-300">
                {WIN_POWERSHELL_CMD}
              </pre>
            </div>

            <div className="rounded-xl border border-zinc-800/60 bg-zinc-950 p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-white">
                  MACOS TERMINAL
                </span>
                <button
                  type="button"
                  onClick={() => copyCommand("mac", MAC_CMD)}
                  className="inline-flex items-center gap-1 rounded border border-zinc-800/60 px-2 py-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-300 hover:bg-zinc-900/60 hover:text-white"
                >
                  <Copy className="h-3 w-3" />
                  {copiedCmd === "mac" ? "Copied!" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap break-all font-[family-name:var(--font-mono)] text-[11px] leading-relaxed text-zinc-300">
                {MAC_CMD}
              </pre>
            </div>

            <div className="rounded-xl border border-zinc-800/60 bg-zinc-950 p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-white">
                  WINDOWS DPAPI VAULT → UPLOAD CSV
                </span>
                <button
                  type="button"
                  onClick={() => copyCommand("dpapi-tab", WIN_DPAPI_CMD)}
                  className="inline-flex items-center gap-1 rounded border border-zinc-800/60 px-2 py-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-300 hover:bg-zinc-900/60 hover:text-white"
                >
                  <Copy className="h-3 w-3" />
                  {copiedCmd === "dpapi-tab" ? "Copied!" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto font-[family-name:var(--font-mono)] text-[11px] leading-relaxed text-zinc-300">
                {WIN_DPAPI_CMD}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function FileInput({
  label,
  hint,
  file,
  onChange,
}: {
  label: string;
  hint: string;
  file: File | null;
  onChange: (f: File | null) => void;
}) {
  const isUploaded = Boolean(file);
  const borderClass = isUploaded
    ? "border-emerald-500/60 bg-emerald-500/10"
    : "border-zinc-800/60 bg-zinc-950 hover:border-zinc-800/60";

  return (
    <label
      className={`flex cursor-pointer items-center justify-between rounded-xl border border-dashed px-4 py-2.5 transition ${borderClass}`}
    >
      <div className="min-w-0 pr-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-white">{label}</span>
          {isUploaded ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> UPLOADED
            </span>
          ) : (
            <span className="rounded-full bg-zinc-900/60 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
              NOT UPLOADED
            </span>
          )}
        </div>
        <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
          {file ? file.name : hint}
        </div>
      </div>

      <input
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => onChange(e.target.files?.[0] || null)}
      />

      {isUploaded ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            onChange(null);
          }}
          className="rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
        >
          Clear
        </button>
      ) : (
        <span className="rounded-lg border border-zinc-800/60 bg-black px-2.5 py-1 text-[11px] text-zinc-200">
          Browse
        </span>
      )}
    </label>
  );
}
