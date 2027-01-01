"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { CheckCircle2, KeyRound, Plus, Search, Users } from "lucide-react";

import { ImportCsvModal } from "@/components/ImportCsvModal";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { ProfileDrawer } from "@/components/ProfileDrawer";
import {
  AccountRow,
  fetchAllProfiles,
  fetchMe,
  fetchWalletBalances,
  getCachedData,
  getCachedMe,
  GlobalProfileRow,
  UserProfile,
  WalletBalanceEntry,
  warmDashboardData,
} from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

function shortAddr(addr: string) {
  if (!addr) return "-";
  if (addr.length <= 14) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export default function ProfilesPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [profiles, setProfiles] = useState<GlobalProfileRow[]>(() =>
    isFirebaseConfigured ? getCachedData<{ profiles: GlobalProfileRow[] }>("profiles")?.profiles || [] : []
  );
  const [loading, setLoading] = useState(() =>
    isFirebaseConfigured ? !getCachedData<{ profiles: GlobalProfileRow[] }>("profiles") : true
  );
  const [error, setError] = useState<string | null>(null);
  const [incomplete, setIncomplete] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [balances, setBalances] = useState<Record<string, WalletBalanceEntry>>({});
  const [totalUsdt, setTotalUsdt] = useState<number | null>(null);

  const reload = useCallback(async () => {
    const [me, res] = await Promise.all([fetchMe(), fetchAllProfiles()]);
    setUser(me);
    setProfiles(res.profiles);
    fetchWalletBalances()
      .then((b) => {
        setBalances(b.balances || {});
        setTotalUsdt(b.total_usdt);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      router.replace("/");
      return;
    }
    const auth = getFirebaseAuth();
    setIncomplete(new URLSearchParams(window.location.search).get("view") === "incomplete");
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        router.replace("/");
        return;
      }
      const cachedMe = getCachedMe();
      const cachedProfiles = getCachedData<{ profiles: GlobalProfileRow[] }>("profiles");
      if (cachedMe) setUser(cachedMe);
      if (cachedProfiles?.profiles) {
        setProfiles(cachedProfiles.profiles);
        setLoading(false);
      }
      try {
        await reload();
        warmDashboardData();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load profiles.");
      } finally {
        setLoading(false);
      }
    });
    return () => unsub();
  }, [reload, router]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = profiles.filter(p => (p.wallet_ready ?? Boolean(p.has_private_key && p.metamask_address)) !== incomplete);
    if (!q) return list;
    return list.filter(
      (p) =>
        p.profile_name.toLowerCase().includes(q) ||
        p.chrome_dir.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.discord_name.toLowerCase().includes(q) ||
        p.twitter_name.toLowerCase().includes(q) ||
        p.metamask_address.toLowerCase().includes(q) ||
        p.phantom_address.toLowerCase().includes(q)
    );
  }, [profiles, search, incomplete]);

  const selectedDrawerRow: AccountRow | null = useMemo(() => {
    const found = profiles.find((p) => p.id === selectedId);
    if (!found) return null;
    return {
      ...found,
      enabled: true,
      streak: found.max_streak,
      last_checkin_date: "",
      last_checkin_at: "",
      last_tx_hash: "",
      last_status: found.checked_in_today ? "Success" : "Pending",
      last_error: "",
      region: "ASN",
    };
  }, [profiles, selectedId]);

  if (loading) {
    return (
      <div className="min-h-screen">
        <Navbar user={user} />
        <LoadingScreen />
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <Navbar user={user} />

      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:py-8">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              Profiles Directory
            </h1>
            <p className="text-xs text-zinc-400 sm:text-sm">
              {incomplete ? "Incomplete profiles are excluded from all bot actions." : "Active wallets have a MetaMask address and a saved private key."}
            </p>
          </div>

          <button
            onClick={() => setModalOpen(true)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-zinc-200 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            Import CSV / Add Manual
          </button>
        </div>

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4 font-[family-name:var(--font-mono)] text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 text-white">
              <Users className="h-4 w-4" /> {profiles.length} Profiles
            </span>
            <span>
              {profiles.filter((p) => p.has_private_key).length} Keys Saved
            </span>
            {totalUsdt !== null && (
              <span className="text-emerald-300">
                Total ~${totalUsdt.toFixed(2)} USDT
              </span>
            )}
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search profile, email, Discord, X, 0x..."
              className="w-full rounded-xl border border-zinc-800/60 bg-black py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-zinc-800/60 focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        <button className="hub-btn mb-4" onClick={() => setIncomplete(!incomplete)}>
          {incomplete ? "Back to active wallets" : "Review incomplete profiles"}
        </button>
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800/60 bg-[#050505] py-14 text-center">
            <p className="text-sm text-white">{incomplete ? "No incomplete profiles found." : "No matching active profiles."}</p>
            <p className="mt-1 text-xs text-zinc-400">
              Click <strong>Import CSV / Add Manual</strong> above to add profiles with or without
              a CSV.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Profile Cards */}
            <div className="space-y-2.5 md:hidden">
              {filtered.map((prof) => (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => setSelectedId(prof.id)}
                  className="block w-full rounded-2xl border border-zinc-800/60 bg-[#050505] p-4 text-left transition active:bg-zinc-900/80"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">
                          {prof.profile_name}
                        </span>
                        {prof.chrome_dir && (
                          <span className="shrink-0 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500">
                            {prof.chrome_dir}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-zinc-400">
                        {prof.email || "No email"}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-[family-name:var(--font-mono)]">
                      <div className="text-xs font-semibold text-white">{prof.total_score} pts</div>
                      <div className="mt-0.5 text-[10px] text-emerald-300">
                        {balances[(prof.metamask_address || "").toLowerCase()]
                          ? `~$${balances[(prof.metamask_address || "").toLowerCase()].total_usdt.toFixed(2)}`
                          : "—"}
                      </div>
                      <div className="mt-0.5 text-[10px]">
                        {prof.checked_in_today ? (
                          <span className="text-emerald-400">Done</span>
                        ) : (
                          <span className="text-zinc-500">Pending</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/60 pt-2.5 font-[family-name:var(--font-mono)] text-[10px]">
                    <span className="text-zinc-400">
                      {shortAddr(prof.metamask_address)}
                    </span>
                    {prof.has_private_key ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">
                        <KeyRound className="h-3 w-3" /> SAVED
                      </span>
                    ) : (
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-sky-300">
                        MISSING KEY
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl border border-zinc-800/60 bg-[#050505] md:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800/60 bg-zinc-950 font-[family-name:var(--font-mono)] text-[10px] uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">Profile</th>
                      <th className="px-4 py-3">Email</th>
                      <th className="px-4 py-3">Discord / Twitter</th>
                      <th className="px-4 py-3">MetaMask / Phantom</th>
                      <th className="px-4 py-3">Vault Key</th>
                      <th className="px-4 py-3 text-right">Balance (~USDT)</th>
                      <th className="px-4 py-3">Today</th>
                      <th className="px-4 py-3 text-right">Total Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-900/80">
                    {filtered.map((prof) => (
                      <tr
                        key={prof.id}
                        onClick={() => setSelectedId(prof.id)}
                        className="cursor-pointer transition hover:bg-zinc-900/80"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{prof.profile_name}</div>
                          <div className="font-[family-name:var(--font-mono)] text-[11px] text-zinc-500">
                            {prof.chrome_dir || "-"}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">{prof.email || "-"}</td>
                        <td className="px-4 py-3">
                          <div className="text-zinc-200">{prof.discord_name || "-"}</div>
                          <div className="text-[11px] text-zinc-500">{prof.twitter_name || "-"}</div>
                        </td>
                        <td className="px-4 py-3 font-[family-name:var(--font-mono)] text-[11px]">
                          <div className="text-zinc-200">{shortAddr(prof.metamask_address)}</div>
                          <div className="text-zinc-500">{shortAddr(prof.phantom_address)}</div>
                        </td>
                        <td className="px-4 py-3">
                          {prof.has_private_key ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-300">
                              <KeyRound className="h-3 w-3" /> SAVED
                            </span>
                          ) : (
                            <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-sky-300">
                              MISSING
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-[family-name:var(--font-mono)]">
                          {(() => {
                            const bal = balances[(prof.metamask_address || "").toLowerCase()];
                            return bal ? (
                              <>
                                <div className="text-xs font-medium text-emerald-300">~${bal.total_usdt.toFixed(2)}</div>
                                <div className="text-[10px] text-zinc-500">{bal.bnb} BNB</div>
                              </>
                            ) : (
                              <span className="text-zinc-500">—</span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3">
                          {prof.checked_in_today ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Done
                            </span>
                          ) : (
                            <span className="text-zinc-500">Pending</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-[family-name:var(--font-mono)] font-semibold text-white">
                          {prof.total_score} pts
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </main>

      <ProfileDrawer
        account={selectedDrawerRow}
        projectName="All Enrolled Projects"
        balance={selectedDrawerRow ? balances[(selectedDrawerRow.metamask_address || "").toLowerCase()] || null : null}
        onClose={() => setSelectedId(null)}
        onSaved={reload}
      />

      <ImportCsvModal
        slug="4dlabs"
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onImported={reload}
      />
    </div>
  );
}
