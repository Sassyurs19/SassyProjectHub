"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "firebase/auth";
import {
  BarChart3,
  ChevronDown,
  Clock,
  FolderKanban,
  History,
  LayoutGrid,
  LogOut,
  UserCircle2,
} from "lucide-react";

import { getFirebaseAuth } from "@/lib/firebase";
import { clearApiCache, getUtcResetCountdown, UserProfile } from "@/lib/api";

const NAV_ITEMS = [
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/history", label: "History", icon: History },
  { href: "/analysis", label: "Analysis", icon: BarChart3 },
  { href: "/more", label: "More", icon: LayoutGrid },
];

export function Navbar({ user }: { user: UserProfile | null }) {
  const pathname = usePathname();
  const [countdown, setCountdown] = useState(getUtcResetCountdown());
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getUtcResetCountdown()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [menuOpen]);

  async function handleSignOut() {
    setMenuOpen(false);
    clearApiCache();
    await signOut(getFirebaseAuth());
    window.location.href = "/";
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-zinc-800/70 bg-black/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:h-16 sm:gap-4 sm:px-6">
          <div className="flex items-center gap-5">
            <Link href={user ? "/projects" : "/"} prefetch={false} className="flex items-center gap-2.5 transition hover:opacity-90">
              <img
                src="/logo.png"
                alt="Project Hub"
                className="h-8 w-8 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.2)] sm:h-9 sm:w-9"
              />
              <span className="text-sm font-semibold tracking-tight text-white">
                Project Hub
              </span>
            </Link>

            {user && (
              <nav className="hidden items-center gap-1 rounded-xl border border-zinc-800/70 bg-zinc-950/90 p-1 md:flex">
                {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                  const active =
                    pathname === href || (href === "/more" && pathname.startsWith("/more/")) ||
                    (href === "/projects" && (pathname === "/project" || pathname === "/profiles"));
                  return (
                    <Link
                      key={href}
                      href={href}
                      prefetch={false}
                      aria-current={active ? "page" : undefined}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-white text-black shadow-sm"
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

          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="hidden items-center gap-1.5 rounded-full border border-zinc-800/70 bg-zinc-950/90 px-3 py-1 font-[family-name:var(--font-mono)] text-[10px] text-zinc-400 lg:flex">
              <Clock className="h-3 w-3 text-zinc-500" />
              <span className="text-zinc-500">UTC</span>
              <span className="font-medium tabular-nums text-zinc-200">{countdown}</span>
            </div>

            {user && (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-haspopup="menu"
                  className={`flex items-center gap-2 rounded-full border py-1 pl-1.5 pr-2.5 transition ${
                    menuOpen
                      ? "border-zinc-800/60 bg-white/[0.1]"
                      : "border-zinc-800/60 bg-white/[0.04] hover:border-zinc-800/60 hover:bg-zinc-900/80"
                  }`}
                >
                  {user.picture ? (
                    <img
                      src={user.picture}
                      alt={user.name}
                      className="h-6 w-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 font-[family-name:var(--font-mono)] text-[10px] font-bold text-white">
                      {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden max-w-[100px] truncate text-xs font-medium text-zinc-200 lg:inline">
                    {user.name || user.email}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${
                      menuOpen ? "rotate-180 text-white" : ""
                    }`}
                  />
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-56 origin-top-right rounded-2xl border border-zinc-800/60 bg-[#070707]/95 p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.85)] backdrop-blur-xl"
                  >
                    <div className="mb-1 border-b border-zinc-800/60 px-3 py-2">
                      <div className="truncate text-xs font-semibold text-white">
                        {user.name || "Operator"}
                      </div>
                      <div className="truncate font-[family-name:var(--font-mono)] text-[10px] text-zinc-400">
                        {user.email}
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[10px] text-zinc-500 lg:hidden">
                        <Clock className="h-3 w-3" />
                        <span>UTC RESET IN {countdown}</span>
                      </div>
                    </div>

                    <Link
                      href="/account"
                      prefetch={false}
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                        pathname === "/account"
                          ? "bg-white/12 text-white"
                          : "text-zinc-200 hover:bg-zinc-900/80 hover:text-white"
                      }`}
                    >
                      <UserCircle2 className="h-4 w-4 text-zinc-400" />
                      User Profile
                    </Link>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="mt-0.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-300 transition hover:bg-rose-500/15 hover:text-rose-200"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      {user && (
        <nav
          aria-label="Mobile Navigation"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/70 bg-black/95 backdrop-blur-xl md:hidden"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          <div className="mx-auto grid h-16 max-w-md grid-cols-4 items-center gap-1.5 px-2.5">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active =
                pathname === href || (href === "/more" && pathname.startsWith("/more/")) ||
                (href === "/projects" && (pathname === "/project" || pathname === "/profiles"));
              return (
                <Link
                  key={href}
                  href={href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition ${
                    active
                      ? "bg-white text-black"
                      : "text-zinc-400 hover:bg-zinc-900/70 hover:text-white"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-black" : "text-zinc-400"}`} />
                  <span>{label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </>
  );
}
