"use client";
import { useState } from "react";
import { BrandSpinner } from "./BrandLoader";
import PasswordInput from "./PasswordInput";
import ThemeToggle from "./ThemeToggle";
import { getBrowserSupabase, friendlyAuthError } from "@/lib/supabase-browser";

/** Forgot-password (request reset email) + reset-password (set new password
 *  from the email link session). Emails are sent by Supabase Auth; delivery
 *  needs custom SMTP (Resend) configured — see EMAIL-SETUP.md. */
export default function PasswordResetForm({ mode }: { mode: "forgot" | "reset" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setNotice("");
    const sb = getBrowserSupabase();
    if (!sb) { setError("Login is not set up yet. Please contact Menova support."); return; }
    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        // Same message whether or not the account exists (no email enumeration).
        setNotice("If an account exists for this email, a password reset link is on its way. Check your inbox and spam folder.");
      } else {
        const { data } = await sb.auth.getSession();
        if (!data.session) {
          setError("This reset link is invalid or has expired. Please request a new one.");
          return;
        }
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw error;
        setNotice("Password updated! Redirecting to your dashboard…");
        setTimeout(() => { window.location.href = "/dashboard"; }, 1200);
      }
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : "Something went wrong."));
    } finally { setBusy(false); }
  }

  const isForgot = mode === "forgot";
  return (
    <main className="authWrap">
      <section className="authSide">
        <div className="authSideContent">
          <h1>{isForgot ? "Forgot your password?" : "Set a new password"}</h1>
          <p>We build your website, you follow progress, payments and support in your client portal — built for Bangladesh businesses.</p>
          <ul>
            <li>✓ Free consultation — price based on your project</li>
            <li>✓ No monthly subscription</li>
            <li>✓ Bangla + English support</li>
          </ul>
        </div>
      </section>
      <section className="authCard"><div className="authThemeRow"><ThemeToggle /></div>
        <a href="/" aria-label="Menova home">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg logoLightOnly" src="/brand/logo.webp" alt="Menova — Born To Build" /><img className="logoImg logoDarkOnly" src="/brand/logo-dark.webp" alt="" aria-hidden="true" /></a>
        <h2>{isForgot ? "Reset your password" : "Choose a new password"}</h2>
        <form onSubmit={submit} className="authForm">
          {isForgot
            ? <label>Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
            : <label>New password<PasswordInput required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" /></label>}
          {error && <p className="authError" role="alert">{error}</p>}
          {notice && <p className="authNotice" role="status">{notice}</p>}
          <button className="btn btnAccent btnLg" disabled={busy} style={{ width: "100%" }}>
            {busy ? <><BrandSpinner /> Please wait…</> : isForgot ? "Send reset link" : "Update password"}
          </button>
        </form>
        <p className="authSwitch">
          {isForgot
            ? <>Remembered it? <a href="/login">Login</a></>
            : <>Link expired? <a href="/forgot-password">Request a new reset link</a></>}
        </p>
      </section>
    </main>
  );
}
