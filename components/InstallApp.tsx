"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "menova-install-dismissed";
const INSTALLED_KEY = "menova-app-installed";
const AI_DISMISS_KEY = "menova-ai-install-dismissed";
const AI_INSTALLED_KEY = "menova-ai-app-installed";
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari() {
  const ua = window.navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const safari = /safari/i.test(ua) && !/crios|fxios|edgios|opios/i.test(ua);
  return ios && safari;
}

export default function InstallApp() {
  const pathname = usePathname();
  const isAi = pathname === "/ai" || pathname?.startsWith("/ai/");
  const dismissKey = isAi ? AI_DISMISS_KEY : DISMISS_KEY;
  const installedKey = isAi ? AI_INSTALLED_KEY : INSTALLED_KEY;
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<"prompt" | "ios" | "manual">("manual");
  const [showHelp, setShowHelp] = useState(false);
  const deferred = useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    setVisible(false);
    setShowHelp(false);
    deferred.current = null;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    const eligible = () => {
      if (isStandalone()) return false;
      if (window.innerWidth > 820) return false;
      try {
        if (localStorage.getItem(installedKey) === "1") return false;
        const dismissed = Number(localStorage.getItem(dismissKey) || 0);
        if (dismissed && Date.now() - dismissed < DISMISS_MS) return false;
      } catch {}
      return true;
    };

    const maybeShow = (nextMode: "prompt" | "ios" | "manual") => {
      if (!eligible()) return;
      setMode(nextMode);
      timer = setTimeout(() => {
        if (eligible()) setVisible(true);
      }, 1800);
    };

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferred.current = e as BeforeInstallPromptEvent;
      maybeShow("prompt");
    };
    const onInstalled = () => {
      try { localStorage.setItem(installedKey, "1"); } catch {}
      setVisible(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    if (isIosSafari()) {
      maybeShow("ios");
    } else {
      // Android / other mobile browsers: if no install prompt arrives,
      // still offer the app with menu instructions.
      timer = setTimeout(() => {
        if (!deferred.current) maybeShow("manual");
      }, 3500);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      if (timer) clearTimeout(timer);
    };
  }, [pathname, dismissKey, installedKey]);

  const dismiss = () => {
    try { localStorage.setItem(dismissKey, String(Date.now())); } catch {}
    setVisible(false);
  };

  const install = async () => {
    if (mode === "prompt" && deferred.current) {
      const promptEvent = deferred.current;
      deferred.current = null;
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice?.outcome === "accepted") {
        try { localStorage.setItem(installedKey, "1"); } catch {}
        setVisible(false);
      } else {
        dismiss();
      }
      return;
    }
    setShowHelp(true);
  };

  if (!visible) return null;

  return (
    <div className={`installApp${isAi ? " installAppAi" : ""}`} role="dialog" aria-label={isAi ? "Install the Menova AI app" : "Install the Menova app"}>
      <img className="installAppIcon" src="/brand/icon-192.png" alt="" width={48} height={48} />
      <div className="installAppText">
        <b>Try our App</b>
        <span>
          {showHelp
            ? mode === "ios"
              ? "Tap Share, then “Add to Home Screen”."
              : "Tap the browser menu (⋮), then “Install app” or “Add to Home screen”."
            : isAi
              ? "Install Menova AI on your phone — chat anytime, works like a real app."
              : "Install Menova on your phone — faster access, works like a real app."}
        </span>
      </div>
      {!showHelp && (
        <button type="button" className="installAppBtn" onClick={install}>
          Install
        </button>
      )}
      <button type="button" className="installAppClose" onClick={dismiss} aria-label="Dismiss install prompt">
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
