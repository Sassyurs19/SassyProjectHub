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
  const bwClass = `${className} grayscale contrast-125`;

  if (normSlug === "4dlabs" || normAdapter === "4dlabs") {
    return <img src="/4dlabs-logo.png" alt={name} className={bwClass} />;
  }
  if (normSlug === "titanx" || normAdapter === "titanx") {
    return <img src="/titanx-logo.svg" alt={name} className={bwClass} />;
  }
  if (normSlug === "kin-id" || normAdapter === "kin") {
    return (
      <img
        src="/kin-logo-bw.png"
        alt={name}
        className={bwClass}
      />
    );
  }
  return (
    <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-white">
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}
