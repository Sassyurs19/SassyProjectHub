"use client";

export function ProjectLogo({
  slug,
  adapter,
  name,
  className = "h-full w-full object-contain",
}: {
  slug: string;
  adapter?: string;
  name: string;
  className?: string;
}) {
  const normSlug = slug.toLowerCase();
  const normAdapter = (adapter || "").toLowerCase();

  if (normSlug === "4dlabs" || normAdapter === "4dlabs") {
    return <img src="/4dlabs-logo.png" alt={name} className={className} />;
  }
  if (normSlug === "titanx" || normAdapter === "titanx") {
    return <img src="/titanx-logo.svg" alt={name} className={className} />;
  }
  if (normSlug === "kin-id" || normAdapter === "kin") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-label={name} className={className}>
        <circle cx="12" cy="12" r="9.5" stroke="white" strokeWidth="1.6" />
        <path d="M8.5 7.5v9M15.5 7.5L9.8 12l5.7 4.5" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-white">
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}
