"use client";

import { referralsPaused } from "../maintenance";
import { useEffect, useState } from "react";
import { AccountRow, fetchWorkspace, streamVerifyProject } from "@/lib/api";

function inviteUrl(input: string) {
  const match = /^(?:https:\/\/dapp\.4dlabs\.space\/join\/)?([a-zA-Z0-9_-]{1,128})\/?$/.exec(input.trim());
  return match ? "https://dapp.4dlabs.space/join/" + match[1] : "";
}

export default function ReferralsPage() {
  if (referralsPaused) return (
    <section className="hub-card p-6">
      <h1 className="hub-title">Referrals</h1>
      <p className="mt-3 text-zinc-300">Under maintenance. Please check back later.</p>
    </section>
  );
  return <ReferralTools />;
}

function ReferralTools() {
  const [input, setInput] = useState("ORHZP6HK");
  const invite = inviteUrl(input);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [selected, setSelected] = useState("");
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("Loading wallets...");
  const [copy, setCopy] = useState("Copy link");
  const wallet = accounts.find(a => a.id === selected);

  useEffect(() => {
    fetchWorkspace("4dlabs").then(({ accounts }) => {
      setAccounts(accounts.filter(a => a.metamask_address));
      setNotice(accounts.some(a => a.metamask_address) ? "" : "Add the inviting wallet to your 4DLabs project to check points.");
    }).catch(() => setNotice("Could not load project wallets."));
  }, []);

  async function refresh() {
    if (!wallet || checking) return;
    setChecking(true);
    setNotice("");
    let received = false;
    try {
      await streamVerifyProject("4dlabs", { profile_id: wallet.id }, event => {
        if (event.type !== "result" || event.profile_id !== wallet.id || event.refer_score == null) return;
        received = true;
        setAccounts(prev => prev.map(a => a.id === wallet.id ? { ...a, refer_score: event.refer_score } : a));
        setNotice("Updated from 4DLabs.");
      });
    } catch {
      received = false;
    } finally {
      if (!received) setNotice("No fresh score returned. Any displayed value is the last known score.");
      setChecking(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5 text-sm">
      <h1 className="text-2xl font-semibold">Referrals</h1>
      <label className="block">4DLabs invite link or code
        <input value={input} spellCheck={false} autoCapitalize="none" aria-invalid={!invite}
          className="mt-2 block w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3"
          onChange={e => { setInput(e.target.value); setCopy("Copy link"); }} />
      </label>
      {invite ? (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-zinc-900 p-4">
        <a className="break-all text-violet-300 underline" href={invite} target="_blank" rel="noreferrer">{invite}</a>
        <button className="rounded-lg bg-white px-4 py-2 font-semibold text-black" onClick={async () => {
          try {
            await navigator.clipboard.writeText(invite);
            setCopy("Copied");
          } catch { setCopy("Select link to copy"); }
        }}>{copy}</button>
      </div>
      ) : <p role="alert" className="text-amber-300">Enter a code or an https://dapp.4dlabs.space/join/ link.</p>}
      <p className="text-zinc-400">New users complete signup on 4DLabs. Check for their user ID and join date in the{" "}
        <a className="underline" href="https://dapp.4dlabs.space/referral" target="_blank" rel="noreferrer">4DLabs referred users list</a>.
        {" "}This page does not verify individual signups.
      </p>
      <div className="rounded-xl border border-zinc-800 p-4">
        <h2 className="text-base font-semibold">Referral points</h2>
        <p className="my-2 text-zinc-400">Select the inviting wallet. Scores cover the entire wallet. A score change alone cannot confirm a specific referral.</p>
        <select aria-label="Inviting wallet" className="w-full rounded-lg bg-zinc-900 p-3" value={selected} disabled={checking}
          onChange={e => { setSelected(e.target.value); setNotice(""); }}>
          <option value="">Choose a wallet</option>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.profile_name} · {a.metamask_address}</option>)}
        </select>
        {wallet && <>
          <div className="my-4 flex flex-wrap items-center justify-between gap-2">
            <span>Last known points <strong className="ml-2 text-xl">{wallet.refer_score ?? "Unavailable"}</strong></span>
            <button disabled={checking || !wallet.has_private_key || !wallet.enabled} onClick={refresh}
              className="rounded-lg bg-violet-200 px-4 py-2 font-semibold text-black disabled:opacity-50">
              {checking ? "Checking..." : "Verify points"}
            </button>
          </div>
          <p className="text-xs text-zinc-400">Verification signs a 4DLabs login with the saved wallet key. Requires an enabled wallet. No BNB transfer.</p>
        </>}
        <p role="status" className="mt-2 text-zinc-300">{notice}</p>
      </div>
      <a className="inline-block text-zinc-300 underline" href="https://docs.4dlabs.space/contributor-guide/referral-program" target="_blank" rel="noreferrer">Referral rates and eligibility</a>
    </div>
  );
}
