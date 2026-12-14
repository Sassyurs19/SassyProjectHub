"use client";

import Link from "next/link";
import { useState } from "react";
import { createReferralBatch } from "@/lib/api";

export default function ReferralsPage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof createReferralBatch>>["created_wallets"]>([]);
  const field = "mt-2 block w-full rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-white";

  return (
    <section className="mb-6 rounded-2xl bg-[#070709]/95 p-4 text-sm sm:p-6">
      <h1 className="text-2xl font-semibold">Referrals</h1>
      <p className="mt-1 text-zinc-400">
        Codes are saved for tracking only. Buzz attempts a 4DLabs check-in.
        New wallets need BNB for gas. Open the <Link className="underline" href="/more/gas-distributor">Gas Distributor</Link> to fund them, then retry Buzz from the project.
      </p>
      <form className="my-4 grid items-end gap-4 sm:grid-cols-3" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const data = new FormData(event.currentTarget);
        const count = Number(data.get("count"));
        setBusy(true);
        setRows([]);
        setMessage("");
        try {
          const result = await createReferralBatch(String(data.get("code")).trim(), count);
          const wallets = result.created_wallets;
          setRows(wallets);
          const done = wallets.filter(w => w.status === "Success").length;
          setMessage([
            wallets.length + " of " + count + " wallets created. " + done + " checked in.",
            wallets.length < count ? "Creation stopped. Check profiles before retrying." : "",
            !result.history_saved ? "Some Buzz results could not be saved. Verify before retrying." : "",
          ].join(" "));
        } catch {
          setMessage("Batch status unavailable. Check profiles before creating more wallets.");
        } finally {
          setBusy(false);
        }
      }}>
        <label>Referral Code<input className={field} name="code" required maxLength={128}
          pattern={String.raw`\S+`} disabled={busy} /></label>
        <label>Number of Wallets<input className={field} name="count" type="number"
          required min={1} max={10} defaultValue={1} disabled={busy} /></label>
        <button className="rounded-lg bg-white p-3 font-semibold text-black disabled:opacity-50" disabled={busy}>
          {busy ? "Creating wallets..." : "Create & Buzz"}
        </button>
      </form>
      <p role="status" className="break-words font-medium">
        {rows.length > 0 && <span className="text-zinc-400">{rows[0].referral_id} · </span>}
        {message}
      </p>
      {rows.map(row => (
        <div key={row.address} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-zinc-800 pt-2">
          <code className="break-all text-xs text-zinc-400">{row.address}</code>
          {row.tx_hash && <a className="underline" href={"https://bscscan.com/tx/" + row.tx_hash}
            target="_blank" rel="noreferrer">Transaction</a>}
          <span className={row.status === "Success" ? "text-emerald-400" : "text-amber-300"}>
            {row.status}
          </span>
        </div>
      ))}
    </section>
  );
}
