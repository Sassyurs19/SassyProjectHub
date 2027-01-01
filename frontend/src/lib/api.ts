import { CLIENT_BUILD_ID } from "./buildVersion";
import { getFirebaseAuth } from "./firebase";

export const API_BASE_URL =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  picture: string;
}

export interface ProjectSummary {
  slug: string;
  name: string;
  description: string;
  chain: string;
  contract_address: string;
  adapter: string;
  default_region: string;
  points_per_checkin: number;
  reminder_enabled: boolean;
  reminder_hour_utc: number;
  total_accounts: number;
  checked_in_today: number;
  pending_today: number;
  total_score: number;
  daily_volume?: number;
  total_volume?: number;
  total_balance_usdcx?: number;
  logged_in_count?: number;
  kin_linked?: boolean;
  kin_is_mining?: boolean;
  kin_balance?: number;
  kin_last_mined_at?: string;
}

export function isActiveJoinedProject(proj: ProjectSummary): boolean {
  const adapter = (proj.adapter || "").toLowerCase();
  const slug = (proj.slug || "").toLowerCase();
  if (adapter === "titanx" || slug === "titanx") return false;
  if (adapter === "kin" || slug === "kin-id") return Boolean(proj.kin_linked);
  return true;
}

export interface AccountRow {
  id: string;
  profile_name: string;
  chrome_dir: string;
  email: string;
  discord_name: string;
  twitter_name: string;
  metamask_address: string;
  phantom_address: string;
  has_private_key: boolean;
  enabled: boolean;
  total_score: number;
  checkin_score?: number | null;
  social_score?: number | null;
  refer_score?: number | null;
  website_rank?: number | null;
  last_verified_at?: string;
  streak: number;
  last_checkin_date: string;
  last_checkin_at: string;
  last_tx_hash: string;
  last_status: string;
  checked_in_today: boolean;
  last_error: string;
  region: string;
  updated_at: string;
  session_active?: boolean;
  session_expires_at?: string;
  party?: string;
  account_id?: string;
  balance_usdcx?: number;
  account_value_usdcx?: number;
  daily_volume?: number;
  total_volume?: number;
  daily_pnl?: number;
  open_positions_count?: number;
  last_trade_date?: string;
  last_trade_at?: string;
  traded_today?: boolean;
}

export interface HistoryRow {
  id: string;
  profile_id: string;
  profile_name: string;
  metamask_address: string;
  region: string;
  status: string;
  tx_hash: string;
  fee_bnb: string;
  score_delta: number;
  error: string;
  timestamp: string;
  action?: string;
  market?: string;
  side?: string;
  size?: string;
  price?: string;
  volume_usdcx?: number;
  fee_usdcx?: number;
  realized_pnl?: number;
  order_id?: string;
}

export interface WorkspaceResponse {
  project: ProjectSummary;
  accounts: AccountRow[];
  history: HistoryRow[];
  today_utc: string;
}

export interface BuzzEvent {
  type: "start" | "progress" | "result" | "done" | "error" | "log";
  mode?: "buzz" | "verify";
  message?: string;
  project?: string;
  index?: number;
  total?: number;
  profile_id?: string;
  profile_name?: string;
  metamask_address?: string;
  status?: string;
  region?: string;
  tx_hash?: string;
  fee_bnb?: string;
  score_delta?: number;
  total_score?: number;
  streak?: number;
  website_score?: number | null;
  checkin_score?: number | null;
  social_score?: number | null;
  refer_score?: number | null;
  cumulative_rank?: number | null;
  error?: string;
  reason?: string;
  success?: number;
  skipped?: number;
  failed?: number;
  done_today?: number;
  pending_today?: number;
  unready?: number;
  detail?: string;
}

async function authHeaders(): Promise<Record<string, string>> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error("Not signed in.");
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...headers,
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.detail) message = errBody.detail;
    } catch {
      // ignore non-JSON error
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  return response.json() as Promise<T>;
}

let _meCache: { uid: string; profile: UserProfile } | null = null;
let _meInFlight: { uid: string; promise: Promise<UserProfile> } | null = null;
const _dataCache = new Map<string, { uid: string; data: unknown }>();
const _dataInFlight = new Map<string, { uid: string; promise: Promise<unknown> }>();
let _warmedUid = "";

const SS_PREFIX = `hub_swr_${CLIENT_BUILD_ID}:`;

function ssRead<T>(uid: string, key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(`${SS_PREFIX}${uid}:${key}`);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function ssWrite(uid: string, key: string, data: unknown): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(`${SS_PREFIX}${uid}:${key}`, JSON.stringify(data));
  } catch {
    // Ignore quota or private mode storage errors.
  }
}

function ssClear(): void {
  if (typeof window === "undefined") return;
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith("hub_swr_")) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function clearApiCache() {
  _meCache = null;
  _meInFlight = null;
  _warmedUid = "";
  _dataCache.clear();
  _dataInFlight.clear();
  ssClear();
}

export function invalidateDataCache(keys?: string[]) {
  if (!keys) {
    _dataCache.clear();
    _dataInFlight.clear();
    ssClear();
    return;
  }
  const uid = getFirebaseAuth().currentUser?.uid;
  for (const k of keys) {
    _dataCache.delete(k);
    _dataInFlight.delete(k);
    if (uid && typeof window !== "undefined") {
      try {
        sessionStorage.removeItem(`${SS_PREFIX}${uid}:${k}`);
      } catch {
        // ignore
      }
    }
  }
}

export function getCachedMe(): UserProfile | null {
  if (typeof window === "undefined") return null;
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) return null;
  if (_meCache && _meCache.uid === uid) return _meCache.profile;
  const stored = ssRead<UserProfile>(uid, "__me");
  if (stored) {
    _meCache = { uid, profile: stored };
    return stored;
  }
  return null;
}

export function getCachedData<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) return null;
  const entry = _dataCache.get(key);
  if (entry && entry.uid === uid) return entry.data as T;
  const stored = ssRead<T>(uid, key);
  if (stored !== null) {
    _dataCache.set(key, { uid, data: stored });
    return stored;
  }
  return null;
}

async function cachedApiFetch<T>(key: string, path: string): Promise<T> {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (uid) {
    const existing = _dataInFlight.get(key);
    if (existing && existing.uid === uid) {
      return existing.promise as Promise<T>;
    }
  }
  const promise = apiFetch<T>(path)
    .then((data) => {
      if (uid && getFirebaseAuth().currentUser?.uid === uid) {
        _dataCache.set(key, { uid, data });
        ssWrite(uid, key, data);
      }
      return data;
    })
    .finally(() => {
      const cur = _dataInFlight.get(key);
      if (cur && cur.promise === promise) {
        _dataInFlight.delete(key);
      }
    });
  if (uid) {
    _dataInFlight.set(key, { uid, promise });
  }
  return promise;
}

export function fetchMe(force = false): Promise<UserProfile> {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) {
    clearApiCache();
    return Promise.reject(new Error("Not signed in."));
  }
  if (!force) {
    const cached = getCachedMe();
    if (cached) return Promise.resolve(cached);
  }
  if (!force && _meInFlight && _meInFlight.uid === uid) {
    return _meInFlight.promise;
  }
  const promise = apiFetch<UserProfile>("/api/me")
    .then((profile) => {
      if (getFirebaseAuth().currentUser?.uid === uid) {
        _meCache = { uid, profile };
        ssWrite(uid, "__me", profile);
      }
      return profile;
    })
    .finally(() => {
      if (_meInFlight?.uid === uid) _meInFlight = null;
    });
  _meInFlight = { uid, promise };
  return promise;
}

export function warmDashboardData(): void {
  if (typeof window === "undefined") return;
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid || _warmedUid === uid) return;
  _warmedUid = uid;
  window.setTimeout(() => {
    if (getFirebaseAuth().currentUser?.uid !== uid) return;
    if (!getCachedData("projects")) void fetchProjects().catch(() => {});
    if (!getCachedData("history:500")) void fetchGlobalHistory(500).catch(() => {});
    if (!getCachedData("analysis")) void fetchAnalysis().catch(() => {});
    if (!getCachedData("profiles")) void fetchAllProfiles().catch(() => {});
  }, 150);
}

export function fetchProjects() {
  return cachedApiFetch<{ projects: ProjectSummary[] }>("projects", "/api/projects");
}

export async function createProject(payload: {
  name: string;
  description: string;
  chain: string;
  contract_address: string;
  adapter: string;
  default_region: string;
  points_per_checkin: number;
}) {
  const res = await apiFetch<{ project: ProjectSummary }>("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  invalidateDataCache(["projects", "analysis"]);
  return res;
}

export function fetchWorkspace(slug: string) {
  return cachedApiFetch<WorkspaceResponse>(`workspace:${slug}`, `/api/projects/${encodeURIComponent(slug)}`);
}

export async function importProjectCsvs(
  slug: string,
  files: {
    chromeProfiles?: File | null;
    privateKeysCsv?: File | null;
    metamaskCsv?: File | null;
    discordCsv?: File | null;
    twitterCsv?: File | null;
    autoDeriveAddress?: boolean;
  }
) {
  const form = new FormData();
  if (files.chromeProfiles) form.append("chrome_profiles", files.chromeProfiles);
  if (files.privateKeysCsv) form.append("private_keys_csv", files.privateKeysCsv);
  if (files.metamaskCsv) form.append("metamask_csv", files.metamaskCsv);
  if (files.discordCsv) form.append("discord_csv", files.discordCsv);
  if (files.twitterCsv) form.append("twitter_csv", files.twitterCsv);
  form.append("auto_derive_address", String(Boolean(files.autoDeriveAddress)));

  const res = await apiFetch<{
    created: number;
    updated: number;
    keys_saved: number;
    key_errors: string[];
    total_processed: number;
  }>(
    `/api/projects/${encodeURIComponent(slug)}/import-csv`,
    { method: "POST", body: form }
  );
  invalidateDataCache();
  return res;
}

export async function updateProfile(
  profileId: string,
  payload: {
    profile_name?: string;
    chrome_dir?: string;
    email?: string;
    discord_name?: string;
    twitter_name?: string;
    metamask_address?: string;
    phantom_address?: string;
    private_key?: string;
    auto_derive_address?: boolean;
  }
) {
  const res = await apiFetch<{ profile: AccountRow }>(`/api/profiles/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  invalidateDataCache();
  return res;
}

export interface GlobalProfileRow {
  wallet_ready?: boolean;
  id: string;
  profile_name: string;
  chrome_dir: string;
  email: string;
  discord_name: string;
  twitter_name: string;
  metamask_address: string;
  phantom_address: string;
  has_private_key: boolean;
  total_score: number;
  max_streak: number;
  checked_in_today: boolean;
  titanx_points?: number;
  titanx_volume?: number;
  projects: {
    slug: string;
    name: string;
    score: number;
    streak: number;
    checked_in_today: boolean;
  }[];
  updated_at: string;
}

export interface GlobalHistoryRow extends HistoryRow {
  project_slug: string;
  project_name: string;
}

export interface AnalysisOverview {
  kpis: {
    total_projects: number;
    total_profiles: number;
    keys_configured: number;
    total_score: number;
    total_checkins: number;
    total_failed: number;
    success_rate: number;
    total_fee_bnb: string;
    pending_today: number;
  };
  daily_trend: {
    date: string;
    success: number;
    failed: number;
    score: number;
  }[];
  projects: ProjectSummary[];
  leaderboard: {
    id: string;
    profile_name: string;
    chrome_dir: string;
    email: string;
    metamask_address?: string;
    total_score: number;
    checkin_score?: number | null;
    social_score?: number | null;
    refer_score?: number | null;
    website_rank?: number | null;
    last_verified_at?: string;
    max_streak: number;
    checked_in_today: boolean;
    has_private_key: boolean;
  }[];
  titanx_overview?: {
    enabled: boolean;
    total_wallets: number;
    logged_in_wallets: number;
    traded_today: number;
    total_points: number;
    daily_volume: number;
    total_volume: number;
    total_balance_usdcx: number;
    total_trades: number;
    total_failed: number;
    total_fees_usdcx: number;
    daily_trend: {
      date: string;
      volume: number;
      trades: number;
      failed: number;
    }[];
    leaderboard: {
      id: string;
      profile_name: string;
      metamask_address: string;
      total_volume: number;
      daily_volume: number;
      points: number;
      balance_usdcx: number;
      session_active: boolean;
      traded_today: boolean;
    }[];
  };
}

export function fetchAllProfiles() {
  return cachedApiFetch<{ profiles: GlobalProfileRow[] }>("profiles", "/api/profiles");
}

export async function createManualProfile(payload: {
  profile_name: string;
  chrome_dir?: string;
  email?: string;
  discord_name?: string;
  twitter_name?: string;
  metamask_address?: string;
  phantom_address?: string;
  private_key?: string;
  auto_derive_address?: boolean;
  project_slug?: string | null;
}) {
  const res = await apiFetch<{ profile: AccountRow }>("/api/profiles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  invalidateDataCache();
  return res;
}

export async function deleteProfile(profileId: string) {
  const res = await apiFetch<{ deleted: string }>(`/api/profiles/${encodeURIComponent(profileId)}`, {
    method: "DELETE",
  });
  invalidateDataCache();
  return res;
}

export function fetchGlobalHistory(limit = 200) {
  return cachedApiFetch<{ history: GlobalHistoryRow[] }>(`history:${limit}`, `/api/history?limit=${limit}`);
}

export function fetchAnalysis() {
  return cachedApiFetch<AnalysisOverview>("analysis", "/api/analysis");
}

export async function deleteProfileKey(profileId: string) {
  const res = await apiFetch<{ profile: AccountRow }>(
    `/api/profiles/${encodeURIComponent(profileId)}/key`,
    { method: "DELETE" }
  );
  invalidateDataCache();
  return res;
}

async function streamSsePost(
  path: string,
  payload: Record<string, unknown>,
  onEvent: (event: BuzzEvent) => void,
  signal?: AbortSignal
) {
  const headers = await authHeaders();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    cache: "no-store",
    signal,
    headers: {
      ...headers,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok || !response.body) {
    let message = `Stream request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.detail) message = errBody.detail;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const emitChunk = (chunk: string) => {
    for (const rawLine of chunk.split("\n")) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;
      try {
        onEvent(JSON.parse(jsonStr) as BuzzEvent);
      } catch {
        // ignore malformed SSE fragment
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";
    for (const chunk of chunks) {
      emitChunk(chunk);
    }
  }
  if (buffer.trim()) {
    emitChunk(buffer);
  }
}

export async function streamBuzz(
  slug: string,
  payload: { profile_id?: string | null; profile_ids?: string[] | null; region?: string | null },
  onEvent: (event: BuzzEvent) => void,
  signal?: AbortSignal
) {
  try {
    return await streamSsePost(
      `/api/projects/${encodeURIComponent(slug)}/buzz?stream=true`,
      payload,
      onEvent,
      signal
    );
  } finally {
    invalidateDataCache();
  }
}

export async function streamVerifyProject(
  slug: string,
  payload: { profile_id?: string | null; profile_ids?: string[] | null },
  onEvent: (event: BuzzEvent) => void,
  signal?: AbortSignal
) {
  try {
    return await streamSsePost(
      `/api/projects/${encodeURIComponent(slug)}/verify?stream=true`,
      payload,
      onEvent,
      signal
    );
  } finally {
    invalidateDataCache();
  }
}

export interface GasPlanItem {
  hop_id?: string;
  depth?: number;
  from_profile_id?: string;
  from_profile?: string;
  from_address?: string;
  profile_id: string;
  profile_name: string;
  address: string;
  current_bnb: string;
  keep_bnb?: string;
  send_bnb: string;
}

export interface GasPreviewResponse {
  mode: "jumbled";
  sender_address: string;
  sender_balance_bnb: string;
  gas_price_gwei: string;
  total_with_address: number;
  skipped_no_address: number;
  already_funded_count: number;
  pending_count: number;
  hop_count?: number;
  root_hop_count?: number;
  total_send_bnb: string;
  est_gas_bnb: string;
  total_cost_bnb: string;
  sufficient_balance: boolean;
  already_funded: {
    profile_id: string;
    profile_name: string;
    address: string;
    current_bnb: string;
  }[];
  plan: GasPlanItem[];
}

export interface GasStreamEvent {
  type: "start" | "progress" | "result" | "done" | "error";
  index?: number;
  total?: number;
  depth?: number;
  sender?: string;
  from_profile?: string;
  profile_id?: string;
  profile_name?: string;
  address?: string;
  status?: string;
  amount_bnb?: string;
  new_balance_bnb?: string;
  tx_hash?: string;
  reason?: string;
  error?: string;
  sent?: number;
  skipped?: number;
  failed?: number;
  total_sent_bnb?: string;
  sender_balance_bnb?: string;
  detail?: string;
}

export function previewShuffledGas(payload: {
  project_slug: string;
  funding_private_key: string;
  min_bnb: string;
  max_bnb: string;
  skip_above_bnb: string;
  profile_ids?: string[] | null;
}) {
  return apiFetch<GasPreviewResponse>("/api/tools/gas-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function streamSendGas(
  payload: {
    project_slug: string;
    funding_private_key: string;
    plan?: GasPlanItem[] | null;
    min_bnb: string;
    max_bnb: string;
    skip_above_bnb: string;
    min_delay: number;
    max_delay: number;
    profile_ids?: string[] | null;
  },
  onEvent: (event: GasStreamEvent) => void
) {
  return streamSsePost(
    "/api/tools/gas-send",
    payload as unknown as Record<string, unknown>,
    onEvent as unknown as (event: BuzzEvent) => void
  );
}

export function getUtcResetCountdown(): string {
  const now = new Date();
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0
  );
  const diffSec = Math.max(0, Math.floor((nextMidnight - now.getTime()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

export function createReferralBatch(referral_code: string, wallet_count: number) {
  return apiFetch<{
    success: boolean;
    history_saved: boolean;
    referral_submitted: boolean;
    created_wallets: {
      address: string;
      referral_id: string;
      status: "Success" | "Failed" | "Skipped" | "Insufficient Gas";
      tx_hash: string | null;
    }[];
  }>("/api/referral/bulk-create-and-buzz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ referral_code, wallet_count }),
  });
}

export interface TitanXStreamEvent {
  type: "start" | "progress" | "trade" | "result" | "done" | "error";
  mode?: string;
  project?: string;
  index?: number;
  total?: number;
  profile_id?: string;
  profile_name?: string;
  metamask_address?: string;
  status?: string;
  reason?: string;
  error?: string;
  detail?: string;
  event?: string;
  round?: number;
  market?: string;
  side?: string;
  leverage?: number;
  size?: string;
  price?: string;
  filled_size?: number;
  avg_price?: number;
  fee_usdcx?: number;
  volume_usdcx?: number;
  order_id?: string;
  hold_sec?: number;
  balance_usdcx?: number;
  daily_volume?: number;
  total_volume?: number;
  points_total?: number;
  fresh_login?: boolean;
  wallet_volume?: number;
  wallet_trades?: number;
  closed_positions?: number;
  success?: number;
  skipped?: number;
  failed?: number;
}

export async function streamTitanXLoginSync(
  slug: string,
  payload: {
    profile_id?: string | null;
    profile_ids?: string[] | null;
    force_relogin?: boolean;
  },
  onEvent: (event: TitanXStreamEvent) => void
) {
  return streamSsePost(
    `/api/projects/${encodeURIComponent(slug)}/titanx/login-sync`,
    payload,
    onEvent as unknown as (event: BuzzEvent) => void
  );
}

export async function streamTitanXTrade(
  slug: string,
  payload: {
    profile_id?: string | null;
    profile_ids?: string[] | null;
    markets: string[];
    min_leverage: number;
    max_leverage: number;
    size_pct_min: number;
    size_pct_max: number;
    min_hold_sec: number;
    max_hold_sec: number;
    trades_per_wallet: number;
    daily_volume_target: number;
    min_balance_usdcx: number;
    slippage_bps: number;
    min_wallet_delay_sec: number;
    max_wallet_delay_sec: number;
    shuffled: boolean;
  },
  onEvent: (event: TitanXStreamEvent) => void
) {
  return streamSsePost(
    `/api/projects/${encodeURIComponent(slug)}/titanx/trade`,
    payload,
    onEvent as unknown as (event: BuzzEvent) => void
  );
}

export async function streamTitanXCloseAll(
  slug: string,
  payload: {
    profile_id?: string | null;
    profile_ids?: string[] | null;
    slippage_bps?: number;
  },
  onEvent: (event: TitanXStreamEvent) => void
) {
  return streamSsePost(
    `/api/projects/${encodeURIComponent(slug)}/titanx/close-all`,
    payload,
    onEvent as unknown as (event: BuzzEvent) => void
  );
}

export interface WalletBalanceEntry {
  bnb: string;
  usdt_token: string;
  total_usdt: number;
}

export interface WalletBalancesResponse {
  bnb_price_usdt: number;
  total_usdt: number;
  balances: Record<string, WalletBalanceEntry>;
}

export function fetchWalletBalances(slug?: string, refresh = false) {
  const qs = new URLSearchParams();
  if (slug) qs.set("slug", slug);
  if (refresh) qs.set("refresh", "true");
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<WalletBalancesResponse>(`/api/wallets/balances${suffix}`);
}

export interface KinStatusResponse {
  linked: boolean;
  hasRefreshToken?: boolean;
  tokenExpiresAt?: string;
  isMining: boolean;
  balance: number;
  miningRate: number | null;
  lastMinedAt: string;
  lastCheckinAt: string;
  nextCheckIn: string;
  nextMintInSeconds: number;
  cycleReady: boolean;
  cycleHours: number;
  autoMintEnabled: boolean;
  accountLabel: string;
  lastSyncedAt: string;
  lastError: string;
  authProvider: string;
}

export interface KinOidcConfigResponse {
  enabled: boolean;
  issuer: string;
  authorizationEndpoint: string;
  discoveryUrl: string;
  clientId: string;
  redirectUri: string;
  scopes: string;
  resource: string;
}

export interface KinBalanceResponse {
  linked: boolean;
  balance: number;
  miningRate: number | null;
  isMining: boolean;
  source: string;
  syncedAt: string;
  error: string;
}

export function fetchKinStatus(refresh = false) {
  return apiFetch<KinStatusResponse>(`/api/kin/status${refresh ? "?refresh=true" : ""}`);
}

export function fetchKinBalance() {
  return apiFetch<KinBalanceResponse>("/api/kin/balance");
}

export function fetchKinOidcConfig() {
  return apiFetch<KinOidcConfigResponse>("/api/kin/oidc-config");
}

export function exchangeKinPkceCode(payload: {
  code: string;
  code_verifier: string;
  redirect_uri?: string;
}) {
  return apiFetch<KinStatusResponse>("/api/kin/oidc/exchange", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function linkKinSession(payload: {
  session_token: string;
  refresh_token?: string;
  account_label?: string;
  auto_mint_enabled?: boolean;
}) {
  const res = await apiFetch<KinStatusResponse>("/api/kin/link-session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  invalidateDataCache(["projects", "analysis"]);
  return res;
}

export async function unlinkKinSession() {
  const res = await apiFetch<KinStatusResponse>("/api/kin/session", { method: "DELETE" });
  invalidateDataCache(["projects", "analysis"]);
  return res;
}

export async function startKinMining() {
  const res = await apiFetch<{ ok: boolean; status: KinStatusResponse }>("/api/kin/start-mining", {
    method: "POST",
  });
  invalidateDataCache(["projects", "analysis", "history:500"]);
  return res;
}

export async function stopKinMining() {
  const res = await apiFetch<{ ok: boolean; status: KinStatusResponse }>("/api/kin/stop-mining", {
    method: "POST",
  });
  invalidateDataCache(["projects", "analysis", "history:500"]);
  return res;
}

export async function triggerKinCheckin() {
  const res = await apiFetch<{ ok: boolean; status: KinStatusResponse }>("/api/kin/checkin", {
    method: "POST",
  });
  invalidateDataCache(["projects", "analysis", "history:500"]);
  return res;
}

export interface KinLeaderboardResponse {
  ok: boolean;
  leaderboard: unknown;
  parsed: {
    rank: number | null;
    points: number | null;
    entries_count: number;
    raw_keys: string[];
  };
}

export function fetchKinLeaderboard() {
  return apiFetch<KinLeaderboardResponse>("/api/kin/leaderboard");
}
