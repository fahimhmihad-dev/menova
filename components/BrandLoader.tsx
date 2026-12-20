"use client";

import { useId } from "react";

/**
 * Menova branded loading animation (Supabase-style): the orange
 * rounded-square outline draws itself, the "m" strokes in, an
 * orange→blue gradient sweeps across, rings pulse out, the wordmark
 * letters fade up, and a slim orange→blue progress bar fills.
 * Pure SVG + CSS (see .brandLoader* in globals.css), no library.
 * prefers-reduced-motion: static logo + bar (global reduced-motion rule).
 */

function IconPaths({ gradientId, className }: { gradientId: string; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ea481d" />
          <stop offset="55%" stopColor="#f2663a" />
          <stop offset="100%" stopColor="#1c73a4" />
          <animate attributeName="x1" values="-60%;40%;-60%" dur="2.6s" repeatCount="indefinite" />
          <animate attributeName="x2" values="40%;140%;40%" dur="2.6s" repeatCount="indefinite" />
        </linearGradient>
      </defs>
      {/* rounded-square outline — draws around */}
      <rect
        className="brandLoaderRect"
        x="15" y="15" width="90" height="90" rx="27"
        stroke={`url(#${gradientId})`} strokeWidth="9" strokeLinecap="round"
        pathLength={100}
      />
      {/* "m" — strokes in after the outline */}
      <path
        className="brandLoaderM"
        d="M34 85 V57 a13 13 0 0 1 26 0 V85 M60 57 a13 13 0 0 1 26 0 V85"
        stroke={`url(#${gradientId})`} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"
        pathLength={100}
      />
    </svg>
  );
}

export default function BrandLoader({
  label = "Menova",
  tagline = "Born To Build",
  compact = false,
}: {
  label?: string;
  tagline?: string;
  compact?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div className={`brandLoader${compact ? " brandLoaderCompact" : ""}`} role="status" aria-label="Loading Menova">
      <div className="brandLoaderIconWrap" aria-hidden="true">
        <span className="brandLoaderRing" />
        <span className="brandLoaderRing brandLoaderRing2" />
        <span className="brandLoaderGlow" />
        <IconPaths gradientId={`menovaGrad${uid}`} className="brandLoaderIcon" />
      </div>
      <div className="brandLoaderWord" aria-hidden="true">
        {label.split("").map((ch, i) => (
          <span
            key={i}
            className={i === label.length - 1 ? "brandLoaderLetter brandLoaderLetterAccent" : "brandLoaderLetter"}
            style={{ animationDelay: `${0.35 + i * 0.09}s` }}
          >
            {ch}
          </span>
        ))}
      </div>
      {tagline && <div className="brandLoaderTag" aria-hidden="true">{tagline}</div>}
      <div className="brandLoaderBar" aria-hidden="true"><span /></div>
    </div>
  );
}

/** Small inline variant for buttons/forms: icon outline spins as a
 *  dash arc around the pulsing "m". Inherits currentColor backdrop. */
export function BrandSpinner({ size = 18 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <span className="brandSpinner" style={{ width: size, height: size }} aria-hidden="true">
      <IconPaths gradientId={`menovaSpin${uid}`} className="brandSpinnerIcon" />
    </span>
  );
}
