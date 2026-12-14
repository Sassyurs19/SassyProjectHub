import Link from "next/link";
import { ArrowUpRight, Users, Fuel } from "lucide-react";

const tools = [
  { title: "Referrals", href: "/more/referrals", icon: Users,
    description: "Create wallets by referral code and review Buzz results.",
    color: "bg-violet-400/10 text-violet-300" },
  { title: "Gas Distributor", href: "/more/gas-distributor", icon: Fuel,
    description: "Preview and distribute BNB with Multi-Hop Jumbled Relay.",
    color: "bg-amber-400/10 text-amber-300" },
];

export default function MorePage() {
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight text-white">More</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {tools.map(({ title, href, icon: Icon, description, color }) => (
          <Link key={href} href={href}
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
