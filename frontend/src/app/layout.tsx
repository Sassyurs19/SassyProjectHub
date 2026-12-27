import type { Metadata } from "next";
import { FreshnessGuard } from "@/components/FreshnessGuard";
import { OpeningIntro } from "@/components/OpeningIntro";
import { RenderHeroBackground } from "@/components/RenderHeroBackground";
import "./globals.css";

export const metadata: Metadata = {
  title: "Project Hub",
  description:
    "Black & white Web3 project management suite for Chrome profiles, hidden key vaults, daily Buzz check-ins, analytics, and history.",
  icons: {
    icon: "/logo.png",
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
        <link rel="preload" as="image" href="/opening-intro-v3.webp" type="image/webp" />
        <link rel="preload" as="image" href="/loading-loop-v3.webp" type="image/webp" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(sessionStorage.getItem("hub_opening_intro_seen")!=="1"&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches){document.documentElement.dataset.introPlaying="true";}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen bg-black text-white antialiased selection:bg-white selection:text-black">
        <FreshnessGuard />
        <OpeningIntro />
        <RenderHeroBackground />
        <div className="hub-app-shell relative z-10 min-h-screen">{children}</div>
      </body>
    </html>
  );
}
