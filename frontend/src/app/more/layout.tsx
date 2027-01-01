"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { onAuthStateChanged } from "firebase/auth";
import { ArrowLeft } from "lucide-react";
import { LoadingScreen } from "@/components/LoadingScreen";
import { Navbar } from "@/components/Navbar";
import { fetchMe, getCachedMe, UserProfile } from "@/lib/api";
import { getFirebaseAuth, isFirebaseConfigured } from "@/lib/firebase";

export default function MoreLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [user, setUser] = useState<UserProfile | null>(() => (isFirebaseConfigured ? getCachedMe() : null));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isFirebaseConfigured) return router.replace("/");
    const auth = getFirebaseAuth();
    return onAuthStateChanged(auth, async (session) => {
      if (!session) {
        setUser(null);
        setFailed(false);
        return router.replace("/");
      }
      const cached = getCachedMe();
      if (cached) {
        setUser(cached);
        return;
      }
      setFailed(false);
      try {
        const me = await fetchMe();
        if (auth.currentUser?.uid === session.uid) setUser(me);
      } catch {
        setFailed(true);
      }
    });
  }, [router]);

  if (!user && !failed) {
    return (
      <div className="min-h-screen">
        <Navbar user={null} />
        <LoadingScreen />
      </div>
    );
  }
  return (
    <div className="min-h-screen">
      <Navbar user={user} />
      <main className="mx-auto max-w-5xl px-4 pb-28 pt-8 sm:px-8 sm:pt-12">
        {path.startsWith("/more/") && (
          <Link href="/more" className="mb-6 inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white">
            <ArrowLeft size={16} /> More
          </Link>
        )}
        {user ? <div key={user.uid}>{children}</div> : <Link href="/">Sign in again to access your tools.</Link>}
      </main>
    </div>
  );
}
