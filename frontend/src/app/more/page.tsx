import { referralsPaused } from "./maintenance";
import Link from "next/link";
import { ArrowUpRight, Users, Fuel } from "lucide-react";

const tools = [
  { title: "Referrals", href: "/more/referrals", icon: Users,
    description: "Share the invite link and check referral points by wallet.",
    color: "bg-violet-400/10 text-violet-300" },
  { title: "Gas Distributor", href: "/more/gas-distributor", icon: Fuel,
    description: "Preview and distribute BNB with Multi-Hop Jumbled Relay.",
    color: "bg-cyan-400/10 text-cyan-300" },
];

export default function MorePage() {
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight text-white">More</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {tools.map(({ title, href, icon: Icon, description, color }) => referralsPaused && href === "/more/referrals" ? (
          <section key={href} className="hub-card p-6" aria-disabled="true">
            <div className="hub-head mb-6">
              <div className="rounded-xl bg-zinc-900 p-3 text-zinc-400"><Icon size={22}/></div>
              <span className="rounded-full bg-zinc-800 px-3 py-1 text-xs text-zinc-300">Under maintenance</span>
            </div>
            <h2 className="text-xl font-semibold text-zinc-300">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">Referral tools are temporarily unavailable.</p>
          </section>
        ) : (
          <Link key={href} href={href} prefetch={false}
            className="group rounded-2xl border border-zinc-800 bg-zinc-950 p-6 transition hover:border-zinc-600 hover:bg-zinc-900 focus-visible:ring-2 focus-visible:ring-white">
            <div className="mb-6 flex items-center justify-between">
              <div className={`rounded-xl p-3 ${color}`}><Icon size={22} /></div>
              <ArrowUpRight className="text-zinc-500 transition group-hover:text-white" size={20} />
            </div>
            <h2 className="text-xl font-semibold text-white">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">{description}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
