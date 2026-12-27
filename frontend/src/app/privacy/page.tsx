import Link from "next/link";

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-14 text-sm leading-relaxed text-zinc-300">
      <Link href="/" className="text-xs text-zinc-400 hover:text-white">
        ← Back to SassyProject Hub
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight text-white">Privacy Policy</h1>
      <p className="mt-2 font-[family-name:var(--font-mono)] text-xs text-zinc-500">
        Last updated: December 27, 2026
      </p>

      <section className="mt-8 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white">1. Information We Collect</h2>
          <p className="mt-1.5 text-zinc-400">
            When you sign in with Google via Firebase Authentication, SassyProject Hub receives
            your basic profile information (name, email address, and profile photo URL) to
            identify your account and enforce allowlist access. Any project profiles, wallet
            addresses, or credentials you choose to save are stored solely under your user ID in
            Cloud Firestore.
          </p>
        </div>

        <div>
          <h2 className="text-base font-semibold text-white">2. How Credentials Are Protected</h2>
          <p className="mt-1.5 text-zinc-400">
            Submitted private keys and session tokens are encrypted write-only on the server using
            per-user HKDF and AES-256-GCM encryption before storage and are never returned to the
            browser or shared with third parties.
          </p>
        </div>

        <div>
          <h2 className="text-base font-semibold text-white">3. Data Sharing &amp; Deletion</h2>
          <p className="mt-1.5 text-zinc-400">
            We do not sell or share your personal information. You can remove stored keys or delete
            your saved profiles anytime inside the app, and you may contact the operator (
            <code className="text-zinc-200">sassyurs19@gmail.com</code>) to request full account
            removal.
          </p>
        </div>
      </section>
    </main>
  );
}
