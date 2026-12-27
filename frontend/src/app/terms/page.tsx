import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-14 text-sm leading-relaxed text-zinc-300">
      <Link href="/" className="text-xs text-zinc-400 hover:text-white">
        ← Back to SassyProject Hub
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">Terms of Service</h1>
      <p className="mt-2 font-[family-name:var(--font-mono)] text-xs text-zinc-500">
        Last updated: December 27, 2026
      </p>

      <section className="mt-8 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white">1. Authorized Use</h2>
          <p className="mt-1.5 text-zinc-400">
            SassyProject Hub is an invite-only project and wallet management tool intended solely
            for accounts and wallets that you own and are authorized to manage.
          </p>
        </div>

        <div>
          <h2 className="text-base font-semibold text-white">2. User Responsibility</h2>
          <p className="mt-1.5 text-zinc-400">
            You remain responsible for maintaining independent backups of your wallet keys and
            complying with the terms of any third-party blockchain networks or services you connect.
          </p>
        </div>

        <div>
          <h2 className="text-base font-semibold text-white">3. Service Availability</h2>
          <p className="mt-1.5 text-zinc-400">
            The service is provided &ldquo;as is&rdquo; without warranty of uninterrupted
            availability. Third-party APIs or RPC endpoints may change or rate-limit requests at
            any time.
          </p>
        </div>
      </section>
    </main>
  );
}
