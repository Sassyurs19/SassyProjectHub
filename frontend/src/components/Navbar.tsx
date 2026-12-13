"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "firebase/auth";
import {
  BarChart3,
  Clock,
  FolderKanban,
  History,
  LogOut,
  UserCircle2,
} from "lucide-react";

import { getFirebaseAuth } from "@/lib/firebase";
import { getUtcResetCountdown, UserProfile } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/history", label: "History", icon: History },
  { href: "/analysis", label: "Analysis", icon: BarChart3 },
  { href: "/account", label: "User Profile", icon: UserCircle2 },
];

export function Navbar({ user }: { user: UserProfile | null }) {
  const pathname = usePathname();
  const [countdown, setCountdown] = useState(getUtcResetCountdown());

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getUtcResetCountdown()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleSignOut() {
    await signOut(getFirebaseAuth());
    window.location.href = "/";
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-black/50 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-7">
          <Link href={user ? "/projects" : "/"} className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="SassyProject Hub"
              className="h-9 w-9 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.2)]"
            />
            <span className="text-sm font-semibold tracking-tight text-white">
              SassyProject Hub
            </span>
          </Link>

          {user && (
            <nav className="hidden items-center gap-1 md:flex">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active =
                  pathname === href ||
                  (href === "/projects" && (pathname === "/project" || pathname === "/profiles"));
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-white/[0.12] text-white ring-1 ring-white/20"
                        : "text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </Link>
                );
              })}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-1.5 font-[family-name:var(--font-mono)] text-[11px] text-zinc-400 sm:flex">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <span className="text-zinc-500">UTC</span>
            <span className="font-medium text-zinc-200">{countdown}</span>
          </div>

          {user && (
            <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-1 pl-2 pr-1.5">
              <Link
                href="/account"
                className="flex items-center gap-2 transition hover:opacity-80"
                title="User Profile"
              >
                {user.picture ? (
                  <img
                    src={user.picture}
                    alt={user.name}
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                )}
                <span className="hidden max-w-[140px] truncate text-xs text-zinc-200 sm:inline">
                  {user.name || user.email}
                </span>
              </Link>
              <button
                onClick={handleSignOut}
                title="Sign Out"
                className="rounded-full p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Nav */}
      {user && (
        <div className="flex items-center gap-1 overflow-x-auto border-t border-white/[0.07] px-4 py-2 md:hidden">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const active =
              pathname === href ||
              (href === "/projects" && (pathname === "/project" || pathname === "/profiles"));
            return (
              <Link
                key={href}
                href={href}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  active ? "bg-white/[0.12] text-white ring-1 ring-white/20" : "text-zinc-400 hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </Link>
            );
          })}
        </div>
      )}
    </header>
  );
}
