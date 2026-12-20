"use client";

import { useId } from "react";

/**
 * Menova branded loader: just the "m" sign. A faint m sits underneath and
 * the logo gradient (orange -> blue) sweeps/fills across it left to right,
 * looping. No box, no progress line. Wordmark + tagline below.
 * Pure SVG + CSS, reduced-motion = static gradient m.
 */
function MSign({ uid, className }: { uid: string; className?: string }) {
  const grad = `menovaMGrad${uid}`;
  const clip = `menovaMClip${uid}`;
  const d = "M22 92 V52 a19 19 0 0 1 38 0 V92 M60 52 a19 19 0 0 1 38 0 V92";
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={grad} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#ea481d" />
          <stop offset="55%" stopColor="#f2663a" />
          <stop offset="100%" stopColor="#1c73a4" />
        </linearGradient>
        <clipPath id={clip}>
          <rect className="brandLoaderSweep" x="0" y="0" width="0" height="120" />
        </clipPath>
      </defs>
      <path d={d} stroke="#0f2f4a" strokeOpacity="0.12" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
      <g clipPath={`url(#${clip})`}>
        <path d={d} stroke={`url(#${grad})`} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
      </g>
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
        <span className="brandLoaderGlow" />
        <MSign uid={uid} className="brandLoaderIcon" />
      </div>
      <div className="brandLoaderWord" aria-hidden="true">
        {label.split("").map((ch, i) => (
          <span
            key={i}
            className={i === label.length - 1 ? "brandLoaderLetter brandLoaderLetterAccent" : "brandLoaderLetter"}
            style={{ animationDelay: `${0.25 + i * 0.09}s` }}
          >
            {ch}
          </span>
        ))}
      </div>
      {tagline && <div className="brandLoaderTag" aria-hidden="true">{tagline}</div>}
    </div>
  );
}

/** Small inline variant for buttons/forms: mini m with same color sweep. */
export function BrandSpinner({ size = 18 }: { size?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <span className="brandSpinner" style={{ width: size, height: size }} aria-hidden="true">
      <MSign uid={uid} className="brandSpinnerIcon" />
    </span>
  );
}
