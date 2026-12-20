"use client";

import { useEffect, useState } from "react";
import BrandLoader from "@/components/BrandLoader";

/**
 * Initial page-load splash: branded loader as a fixed overlay (page
 * content renders beneath it, so SEO/first paint are unaffected),
 * fades out once the page is ready. Minimum ~900ms so the animation
 * is seen, hard cap 2.5s so it can never get stuck.
 */
export default function Splash() {
  const [phase, setPhase] = useState<"show" | "leaving" | "gone">("show");

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const minMs = reduced ? 250 : 900;
    const start = performance.now();
    let done = false;
    let fadeTimer: ReturnType<typeof setTimeout>;

    const finish = () => {
      if (done) return;
      done = true;
      const wait = Math.max(0, minMs - (performance.now() - start));
      fadeTimer = setTimeout(() => {
        setPhase("leaving");
        setTimeout(() => setPhase("gone"), 480);
      }, wait);
    };

    if (document.readyState === "complete") finish();
    else window.addEventListener("load", finish);
    const cap = setTimeout(finish, 2500); // never stuck, even if load stalls

    return () => {
      window.removeEventListener("load", finish);
      clearTimeout(cap);
      clearTimeout(fadeTimer);
    };
  }, []);

  if (phase === "gone") return null;
  return (
    <div className={`brandSplash${phase === "leaving" ? " brandSplashLeaving" : ""}`} aria-hidden={phase === "leaving"}>
      <BrandLoader />
    </div>
  );
}
