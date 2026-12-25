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

const WIN_CHROME_CMD = `$dl = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path
if (-not $dl) { $dl = Join-Path $env:USERPROFILE "Downloads" }
$json = Get-Content -Raw "$env:LOCALAPPDATA\\Google\\Chrome\\User Data\\Local State" | ConvertFrom-Json
$rows = $json.profile.info_cache.PSObject.Properties | ForEach-Object {
    [PSCustomObject]@{ Profile = $_.Value.name; Directory = $_.Name; Email = $_.Value.user_name }
} | Sort-Object Profile
$out = Join-Path $dl "Chrome-Profiles.csv"
$rows | Export-Csv $out -NoTypeInformation -Encoding UTF8
Write-Host "Saved $($rows.Count) profiles -> $out"`;

const WIN_WALLET_CAPTURE_CMD = `$dl = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path
if (-not $dl) { $dl = Join-Path $env:USERPROFILE "Downloads" }
$chrome = @("$env:ProgramFiles\\Google\\Chrome\\Application\\chrome.exe", "\${env:ProgramFiles(x86)}\\Google\\Chrome\\Application\\chrome.exe", "$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$csvPath = Join-Path $dl "Chrome-Profiles.csv"
$profiles = if (Test-Path $csvPath) { Import-Csv $csvPath } else {
    $j = Get-Content -Raw "$env:LOCALAPPDATA\\Google\\Chrome\\User Data\\Local State" | ConvertFrom-Json
    $j.profile.info_cache.PSObject.Properties | ForEach-Object { [PSCustomObject]@{ Profile = $_.Value.name; Directory = $_.Name } } | Sort-Object Profile
}
$mmOut = Join-Path $dl "MetaMask-Addresses.csv"
$pkOut = Join-Path $dl "Private-Keys.csv"
$mmRows = @(); $pkRows = @(); $i = 0
foreach ($p in $profiles) {
    $i++
    Write-Host "\`n[$i/$($profiles.Count)] Opening $($p.Profile) ($($p.Directory))..." -ForegroundColor Cyan
    if ($chrome) { Start-Process $chrome "--profile-directory=\`"$($p.Directory)\`"" }
    $addr = (Read-Host "MetaMask Address (Enter to skip)").Trim()
    if (-not $addr) { continue }
    $sec = Read-Host "Private Key (hidden, Enter to skip)" -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { $pk = [Runtime.InteropServices.Marshal]::PtrToStringAuto($ptr).Trim() } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    if (-not $pk) { continue }
    $mmRows += [PSCustomObject]@{ Profile = $p.Profile; Address = $addr }
    $pkRows += [PSCustomObject]@{ Profile = $p.Profile; PrivateKey = $pk }
    $mmRows | Export-Csv $mmOut -NoTypeInformation -Encoding UTF8
    $pkRows | Export-Csv $pkOut -NoTypeInformation -Encoding UTF8
}
Write-Host "\`nSaved -> $mmOut & $pkOut" -ForegroundColor Green`;

const WIN_SOCIAL_CAPTURE_CMD = `$dl = (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path
if (-not $dl) { $dl = Join-Path $env:USERPROFILE "Downloads" }
$profiles = Import-Csv (Join-Path $dl "Chrome-Profiles.csv")
$discRows = @(); $xRows = @()
foreach ($p in $profiles) {
    Write-Host "\`n$($p.Profile) ($($p.Directory))" -ForegroundColor Cyan
    $d = (Read-Host "Discord username (Enter to skip)").Trim()
    $x = (Read-Host "X username (Enter to skip)").Trim()
    if ($d) { $discRows += [PSCustomObject]@{ Profile = $p.Profile; Username = $d } }
    if ($x) { $xRows += [PSCustomObject]@{ Profile = $p.Profile; Username = $x } }
}
if ($discRows.Count) { $discRows | Export-Csv (Join-Path $dl "Discord-Accounts.csv") -NoTypeInformation -Encoding UTF8 }
if ($xRows.Count) { $xRows | Export-Csv (Join-Path $dl "X-Accounts.csv") -NoTypeInformation -Encoding UTF8 }
Write-Host "Saved optional social CSVs to $dl" -ForegroundColor Green`;

const MAC_CMD = `python3 -c 'import csv,json,os; d=json.load(open(os.path.expanduser("~/Library/Application Support/Google/Chrome/Local State")))["profile"]["info_cache"]; w=csv.writer(open(os.path.expanduser("~/Downloads/Chrome-Profiles.csv"),"w",newline="")); w.writerow(["Profile","Directory","Email"]); [w.writerow([v.get("name",""),k,v.get("user_name","")]) for k,v in d.items()]'`;

const WIN_DPAPI_CMD = `cd E:\\4dlabs-bot; python export_for_cloud_hub.py`;

export function ImportCsvModal({ slug, open, onClose, onImported }: ImportCsvModalProps) {
  const [tab, setTab] = useState<"csv" | "manual" | "command">("csv");

  // CSV tab
  const [chromeFile, setChromeFile] = useState<File | null>(null);
  const [privateKeysFile, setPrivateKeysFile] = useState<File | null>(null);
  const [metamaskFile, setMetamaskFile] = useState<File | null>(null);
  const [discordFile, setDiscordFile] = useState<File | null>(null);
  const [twitterFile, setTwitterFile] = useState<File | null>(null);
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
    if (!chromeFile || !metamaskFile || !privateKeysFile) {
      setError("Upload Chrome Profiles, MetaMask Address, and Private Key CSVs.");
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
        autoDeriveAddress: false,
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
          <form onSubmit={handleCsvSubmit} className="space-y-3">
            <div className="space-y-2">
              <FileInput
                label="Chrome Profiles"
                required
                file={chromeFile}
                onChange={setChromeFile}
              />
              <FileInput
                label="MetaMask Address"
                required
                file={metamaskFile}
                onChange={setMetamaskFile}
              />
              <FileInput
                label="Private Key"
                required
                file={privateKeysFile}
                onChange={setPrivateKeysFile}
              />
            </div>

            <div className="space-y-2 pt-1">
              <div className="font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-500">
                Optional
              </div>
              <FileInput
                label="Discord"
                file={discordFile}
                onChange={setDiscordFile}
              />
              <FileInput
                label="X (Twitter)"
                file={twitterFile}
                onChange={setTwitterFile}
              />
            </div>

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
                disabled={loading || !chromeFile || !metamaskFile || !privateKeysFile}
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
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-zinc-400">
              All commands save CSVs straight to your <code className="text-white">Downloads</code>{" "}
              folder ready to upload.
            </p>

            <CommandCard
              id="win-chrome"
              title="1. CHROME PROFILES → Chrome-Profiles.csv (WINDOWS)"
              command={WIN_CHROME_CMD}
              copiedId={copiedCmd}
              onCopy={copyCommand}
            />

            <CommandCard
              id="win-wallet"
              title="2. OPEN CHROME PROFILES & CAPTURE METAMASK + PRIVATE KEY"
              subtitle="Opens each Chrome profile directly. Paste MetaMask Address & Private Key, press Enter to save both CSVs to Downloads and jump to the next profile."
              command={WIN_WALLET_CAPTURE_CMD}
              copiedId={copiedCmd}
              onCopy={copyCommand}
            />

            <CommandCard
              id="win-social"
              title="3. OPTIONAL: DISCORD & X CSVs (DOWNLOADS)"
              command={WIN_SOCIAL_CAPTURE_CMD}
              copiedId={copiedCmd}
              onCopy={copyCommand}
            />

            <CommandCard
              id="mac-chrome"
              title="MACOS: CHROME PROFILES → Downloads/Chrome-Profiles.csv"
              command={MAC_CMD}
              copiedId={copiedCmd}
              onCopy={copyCommand}
              wrap
            />
          </div>
        )}
      </div>
    </div>
  );
}

function CommandCard({
  id,
  title,
  subtitle,
  command,
  copiedId,
  onCopy,
  wrap = false,
}: {
  id: string;
  title: string;
  subtitle?: string;
  command: string;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
  wrap?: boolean;
}) {
  return (
    <div className="rounded-xl border border-zinc-800/60 bg-zinc-950 p-3.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-white">
          {title}
        </span>
        <button
          type="button"
          onClick={() => onCopy(id, command)}
          className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-800/60 px-2 py-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-300 hover:bg-zinc-900/60 hover:text-white"
        >
          <Copy className="h-3 w-3" />
          {copiedId === id ? "Copied!" : "Copy"}
        </button>
      </div>
      {subtitle && <p className="mb-2 text-[11px] leading-snug text-zinc-400">{subtitle}</p>}
      <pre
        className={`sassy-scroll max-h-40 overflow-auto rounded-lg bg-black/70 p-2.5 font-[family-name:var(--font-mono)] text-[11px] leading-relaxed text-zinc-300 ${
          wrap ? "whitespace-pre-wrap break-all" : ""
        }`}
      >
        {command}
      </pre>
    </div>
  );
}

function FileInput({
  label,
  required = false,
  file,
  onChange,
}: {
  label: string;
  required?: boolean;
  file: File | null;
  onChange: (f: File | null) => void;
}) {
  const isUploaded = Boolean(file);
  const borderClass = isUploaded
    ? "border-emerald-500/60 bg-emerald-500/10"
    : "border-zinc-800/60 bg-zinc-950 hover:border-zinc-700";

  return (
    <label
      className={`flex cursor-pointer items-center justify-between rounded-xl border border-dashed px-4 py-3 transition ${borderClass}`}
    >
      <div className="min-w-0 pr-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-white">
            {label}
            {required && <span className="ml-0.5 text-rose-400">*</span>}
          </span>
          {isUploaded ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" /> UPLOADED
            </span>
          ) : (
            <span className="rounded-full bg-zinc-900/60 px-2 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
              {required ? "REQUIRED" : "OPTIONAL"}
            </span>
          )}
        </div>
        {file && (
          <div className="mt-0.5 truncate font-[family-name:var(--font-mono)] text-[10px] text-emerald-300/80">
            {file.name}
          </div>
        )}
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
