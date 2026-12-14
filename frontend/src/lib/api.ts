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
}

export interface WorkspaceResponse {
  project: ProjectSummary;
  accounts: AccountRow[];
  history: HistoryRow[];
  today_utc: string;
}

export interface BuzzEvent {
  type: "start" | "progress" | "result" | "done" | "error";
  mode?: "buzz" | "verify";
  project?: string;
  index?: number;
  total?: number;
  profile_id?: string;
  profile_name?: string;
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

export function fetchMe() {
  return apiFetch<UserProfile>("/api/me");
}

export function fetchProjects() {
  return apiFetch<{ projects: ProjectSummary[] }>("/api/projects");
}

export function createProject(payload: {
  name: string;
  description: string;
  chain: string;
  contract_address: string;
  adapter: string;
  default_region: string;
  points_per_checkin: number;
}) {
  return apiFetch<{ project: ProjectSummary }>("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function fetchWorkspace(slug: string) {
  return apiFetch<WorkspaceResponse>(`/api/projects/${encodeURIComponent(slug)}`);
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

  return apiFetch<{
    created: number;
    updated: number;
    keys_saved: number;
    key_errors: string[];
    total_processed: number;
  }>(
    `/api/projects/${encodeURIComponent(slug)}/import-csv`,
    { method: "POST", body: form }
  );
}

export function updateProfile(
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
  return apiFetch<{ profile: AccountRow }>(`/api/profiles/${encodeURIComponent(profileId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export interface GlobalProfileRow {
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
}

export function fetchAllProfiles() {
  return apiFetch<{ profiles: GlobalProfileRow[] }>("/api/profiles");
}

export function createManualProfile(payload: {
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
  return apiFetch<{ profile: AccountRow }>("/api/profiles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteProfile(profileId: string) {
  return apiFetch<{ deleted: string }>(`/api/profiles/${encodeURIComponent(profileId)}`, {
    method: "DELETE",
  });
}

export function fetchGlobalHistory(limit = 200) {
  return apiFetch<{ history: GlobalHistoryRow[] }>(`/api/history?limit=${limit}`);
}

export function fetchAnalysis() {
  return apiFetch<AnalysisOverview>("/api/analysis");
}

export function deleteProfileKey(profileId: string) {
  return apiFetch<{ profile: AccountRow }>(
    `/api/profiles/${encodeURIComponent(profileId)}/key`,
    { method: "DELETE" }
  );
}

async function streamSsePost(
  path: string,
  payload: Record<string, unknown>,
  onEvent: (event: BuzzEvent) => void
) {
  const headers = await authHeaders();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok || !response.body) {
    throw new Error(`Stream request failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() || "";
    for (const chunk of chunks) {
      const line = chunk.trim();
      if (line.startsWith("data:")) {
        const jsonStr = line.slice(5).trim();
        if (jsonStr) {
          onEvent(JSON.parse(jsonStr) as BuzzEvent);
        }
      }
    }
  }
}

export async function streamBuzz(
  slug: string,
  payload: { profile_id?: string | null; profile_ids?: string[] | null; region?: string | null },
  onEvent: (event: BuzzEvent) => void
) {
  return streamSsePost(
    `/api/projects/${encodeURIComponent(slug)}/buzz?stream=true`,
    payload,
    onEvent
  );
}

export async function streamVerifyProject(
  slug: string,
  payload: { profile_id?: string | null; profile_ids?: string[] | null },
  onEvent: (event: BuzzEvent) => void
) {
  return streamSsePost(
    `/api/projects/${encodeURIComponent(slug)}/verify?stream=true`,
    payload,
    onEvent
  );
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
  mode: "jumbled" | "direct";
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
  mode?: "jumbled" | "direct";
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
    mode?: "jumbled" | "direct";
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
