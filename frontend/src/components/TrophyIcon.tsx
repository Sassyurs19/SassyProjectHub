"use client";

type TrophyTier = 1 | 2 | 3;

export function TrophyCup({
  tier,
  size = "sm",
  className = "",
}: {
  tier: TrophyTier;
  size?: "sm" | "lg";
  className?: string;
}) {
  const uid = `trophy-${tier}-${size}`;
  const dims = size === "lg" ? "h-12 w-12" : "h-5 w-5";

  const palette =
    tier === 1
      ? {
          bright: "#FFF4C2",
          mid: "#E8B93A",
          rich: "#B87E0F",
          dark: "#6F4705",
          handle: "#D8A224",
          rim: "#FFF9DC",
          baseTop: "#3A2C12",
          baseBot: "#141008",
          label: "#5C3A02",
          glow: "drop-shadow-[0_0_10px_rgba(232,185,58,0.45)]",
        }
      : tier === 2
        ? {
            bright: "#FFFFFF",
            mid: "#CBD5E1",
            rich: "#7B8A9E",
            dark: "#3E4A59",
            handle: "#B4C0CF",
            rim: "#F8FAFC",
            baseTop: "#272E38",
            baseBot: "#0E1116",
            label: "#334155",
            glow: "drop-shadow-[0_0_8px_rgba(203,213,225,0.32)]",
          }
        : {
            bright: "#FBD0A8",
            mid: "#CD7F32",
            rich: "#8E4E1B",
            dark: "#4E260A",
            handle: "#B86B29",
            rim: "#FDE0C2",
            baseTop: "#322014",
            baseBot: "#120B07",
            label: "#4A2308",
            glow: "drop-shadow-[0_0_8px_rgba(205,127,50,0.35)]",
          };

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-label={tier === 1 ? "Gold trophy" : tier === 2 ? "Silver trophy" : "Bronze trophy"}
      className={`${dims} shrink-0 ${size === "lg" ? palette.glow : ""} ${className}`}
    >
      <defs>
        <linearGradient id={`${uid}-cup`} x1="16" y1="8" x2="48" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.rim} />
          <stop offset="22%" stopColor={palette.bright} />
          <stop offset="52%" stopColor={palette.mid} />
          <stop offset="82%" stopColor={palette.rich} />
          <stop offset="100%" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-stem`} x1="26" y1="36" x2="38" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bright} />
          <stop offset="45%" stopColor={palette.mid} />
          <stop offset="100%" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={`${uid}-base`} x1="18" y1="49" x2="46" y2="59" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.baseTop} />
          <stop offset="100%" stopColor={palette.baseBot} />
        </linearGradient>
        <linearGradient id={`${uid}-shine`} x1="21" y1="10" x2="29" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-plaque`} x1="22" y1="51" x2="42" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bright} />
          <stop offset="50%" stopColor={palette.mid} />
          <stop offset="100%" stopColor={palette.rich} />
        </linearGradient>
      </defs>

      {/* Left & Right Sculpted Handles */}
      <path
        d="M18 14C10.5 14 9 21.5 12.2 26.8C14.1 29.9 17.5 31.3 21 31.5"
        stroke={palette.handle}
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <path
        d="M46 14C53.5 14 55 21.5 51.8 26.8C49.9 29.9 46.5 31.3 43 31.5"
        stroke={palette.dark}
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <path
        d="M46 14C52.6 14 54.2 20.6 51.4 25.8"
        stroke={palette.bright}
        strokeWidth="1.2"
        strokeLinecap="round"
        opacity="0.7"
      />

      {/* Cup Bowl */}
      <path
        d="M17 10H47V22C47 32.5 40.3 39 32 39C23.7 39 17 32.5 17 22V10Z"
        fill={`url(#${uid}-cup)`}
      />

      {/* Rim Lip */}
      <ellipse cx="32" cy="10" rx="15.5" ry="2.8" fill={palette.rim} />
      <ellipse cx="32" cy="10.4" rx="13.2" ry="1.6" fill={palette.dark} opacity="0.45" />

      {/* Specular Reflection Streak */}
      <path
        d="M21.5 13.5H26.8V23.2C26.8 28.4 28.1 32.2 29.8 34.4C25.2 32.7 21.5 28.1 21.5 22.3V13.5Z"
        fill={`url(#${uid}-shine)`}
      />

      {/* Fluted Stem & Collar */}
      <ellipse cx="32" cy="39.5" rx="6.2" ry="2.1" fill={`url(#${uid}-stem)`} />
      <path
        d="M29 40.5H35L36.8 48.2H27.2L29 40.5Z"
        fill={`url(#${uid}-stem)`}
      />
      <ellipse cx="32" cy="48.2" rx="7.6" ry="2.1" fill={palette.mid} />

      {/* Tiered Pedestal Base */}
      <rect x="20" y="49.2" width="24" height="4.2" rx="1.4" fill={`url(#${uid}-base)`} />
      <rect x="16" y="53" width="32" height="5.2" rx="1.8" fill={`url(#${uid}-base)`} />
      <rect x="16" y="53" width="32" height="1" rx="0.5" fill={palette.mid} opacity="0.35" />

      {/* Engraved Metallic Plaque */}
      <rect x="23" y="51.2" width="18" height="4.6" rx="1.2" fill={`url(#${uid}-plaque)`} />

      {/* Rank Number on Cup Center */}
      <text
        x="32"
        y="29.5"
        textAnchor="middle"
        fontSize={size === "lg" ? "15" : "16"}
        fontWeight="800"
        fontFamily="ui-sans-serif, system-ui, sans-serif"
        fill={palette.label}
        opacity="0.88"
      >
        {tier}
      </text>
    </svg>
  );
}
