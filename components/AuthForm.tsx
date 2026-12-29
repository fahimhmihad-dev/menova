"use client";
import { useEffect, useState } from "react";
import { BrandSpinner } from "./BrandLoader";
import PasswordInput from "./PasswordInput";
import ThemeToggle from "./ThemeToggle";
import { getBrowserSupabase, friendlyAuthError } from "@/lib/supabase-browser";
import { useBotCheck } from "./BotCheck";
import { isDisposableEmail, DISPOSABLE_EMAIL_ERROR } from "@/lib/bot-guard";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [name, setName] = useState("");
  const [storeName, setStoreName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [plan, setPlan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const bot = useBotCheck(mode === "signup");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setPlan(q.get("plan") || "");
    // Already logged in? Go straight to dashboard.
    const sb = getBrowserSupabase();
    sb?.auth.getSession().then(({ data }) => {
      if (data.session) window.location.href = "/dashboard";
    });
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setNotice("");
    if (mode === "signup") {
      if (isDisposableEmail(email)) { setError(DISPOSABLE_EMAIL_ERROR); return; }
      const botError = bot.validate();
      if (botError) { setError(botError); return; }
    }
    const sb = getBrowserSupabase();
    if (!sb) { setError("Login is not set up yet. Please contact Menova support."); return; }
    setBusy(true);
    try {
      if (mode === "login") {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        window.location.href = "/dashboard";
      } else {
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { name: name.trim(), store_name: storeName.trim(), plan }, emailRedirectTo: `${window.location.origin}/login` },
        });
        if (error) throw error;
        if (data.session) {
          // No email confirmation required — create profile/store right away.
          await ensureProfileStore(sb, data.session.user.id, name, storeName, email);
          window.location.href = "/dashboard";
        } else {
          setNotice("Account created! Please check your email and click the confirmation link, then log in. If you do not see it, check your spam folder.");
        }
      }
    } catch (err) {
      setError(friendlyAuthError(err instanceof Error ? err.message : "Something went wrong."));
    } finally { setBusy(false); }
  }

  const isSignup = mode === "signup";
  return (
    <main className="authWrap">
      <section className="authSide">
        <div className="authSideContent">
          <h1>{isSignup ? "Start your website project today" : "Welcome back to Menova"}</h1>
          <p>We build your website, you follow progress, payments and support in your client portal — built for Bangladesh businesses.</p>
          <ul>
            <li>✓ Free consultation — price based on your project</li>
            <li>✓ No monthly subscription</li>
            <li>✓ bKash, Nagad, Pathao &amp; Steadfast ready</li>
            <li>✓ Bangla + English support</li>
          </ul>
        </div>
      </section>
      <section className="authCard"><div className="authThemeRow"><ThemeToggle /></div>
        <a href="/" aria-label="Menova home">{/* eslint-disable-next-line @next/next/no-img-element */}<img className="logoImg logoLightOnly" src="/brand/logo.webp" alt="Menova — Born To Build" /><img className="logoImg logoDarkOnly" src="/brand/logo-dark.webp" alt="" aria-hidden="true" /></a>
        <h2>{isSignup ? "Create your account" : "Log in to your client portal"}</h2>
        {plan && isSignup && <p className="planBadge">Interested in package: {plan}</p>}
        <form onSubmit={submit} className="authForm">
          {isSignup && <>
            <label>Your name<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Fahim" autoComplete="name" /></label>
            <label>Business name<input required value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="e.g. Fahim Fashion" /></label>
          </>}
          <label>Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
          <label>Password<PasswordInput required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete={isSignup ? "new-password" : "current-password"} /></label>
          {isSignup && bot.field}
          {error && <p className="authError" role="alert">{error}</p>}
          {notice && <p className="authNotice" role="status">{notice}</p>}
          {!isSignup && <p className="authSwitch" style={{ margin: 0 }}><a href="/forgot-password">Forgot password?</a></p>}
          <button className="btn btnAccent btnLg" disabled={busy} style={{ width: "100%" }}>
            {busy ? <><BrandSpinner /> Please wait…</> : isSignup ? "Create account" : "Login"}
          </button>
        </form>
        <p className="authSwitch">
          {isSignup ? <>Already have an account? <a href="/login">Login</a></> : <>New to Menova? <a href="/signup">Create account</a></>}
        </p>
      </section>
    </main>
  );
}

/** Best-effort profile+store creation; dashboard also ensures these exist,
 *  so a missing table here never blocks signup. */
export async function ensureProfileStore(
  sb: NonNullable<ReturnType<typeof getBrowserSupabase>>,
  userId: string, name: string, storeName: string, email: string
) {
  try {
    await sb.from("profiles").upsert({ id: userId, name: name || null, email });
    const { data: existing } = await sb.from("stores").select("id").eq("owner_id", userId).limit(1);
    if (!existing?.length) {
      await sb.from("stores").insert({ owner_id: userId, name: storeName || "My Store" });
    }
  } catch { /* tables may not exist yet — dashboard handles it */ }
}
