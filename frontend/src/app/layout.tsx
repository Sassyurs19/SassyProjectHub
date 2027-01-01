import type { Metadata } from "next";
import { FreshnessGuard } from "@/components/FreshnessGuard";
import { OpeningIntro } from "@/components/OpeningIntro";
import { RenderHeroBackground } from "@/components/RenderHeroBackground";
import "./globals.css";

export const metadata: Metadata = {
  title: "SassyProject Hub",
  description:
    "SassyProject Hub — Web3 workspace manager for Chrome profiles, encrypted key vaults, daily Buzz check-ins, analytics, and history.",
  icons: {
    icon: "/brand-icon.png",
    apple: "/brand-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <meta httpEquiv="Cache-Control" content="no-cache, no-store, must-revalidate" />
        <meta httpEquiv="Pragma" content="no-cache" />
        <meta httpEquiv="Expires" content="0" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-black text-white antialiased selection:bg-white selection:text-black">
        <FreshnessGuard />
        <OpeningIntro />
        <RenderHeroBackground />
        <div className="relative z-10 min-h-screen">{children}</div>
      </body>
    </html>
  );
}
