"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Keyless bot check for signup forms:
 *  - simple math captcha ("What is 4 + 7?")
 *  - hidden honeypot field (bots fill it, humans never see it)
 *  - minimum fill time (form submitted in <3s is treated as a bot)
 *  This stops casual automated signups only. For stronger protection,
 *  add Cloudflare Turnstile / hCaptcha later (needs site keys).
 *
 *  Usage: const bot = useBotCheck(active); render {bot.field} inside the
 *  form; on submit call bot.validate() — returns an English error string
 *  or null when the check passes. `active` resets the challenge + timer
 *  whenever it flips to true (e.g. signup mode opened). */

const MIN_FILL_MS = 3000;

function newChallenge() {
  const a = 2 + Math.floor(Math.random() * 8); // 2..9
  const b = 2 + Math.floor(Math.random() * 8);
  return { a, b, sum: a + b };
}

export function useBotCheck(active: boolean) {
  const [challenge, setChallenge] = useState(newChallenge);
  const [answer, setAnswer] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const startedAt = useRef<number>(Date.now());

  const reset = useCallback(() => {
    setChallenge(newChallenge());
    setAnswer("");
    setHoneypot("");
    startedAt.current = Date.now();
  }, []);

  useEffect(() => {
    if (active) reset();
  }, [active, reset]);

  const validate = useCallback((): string | null => {
    if (honeypot.trim() !== "") {
      reset();
      return "Something looks automated. Please try again.";
    }
    if (Date.now() - startedAt.current < MIN_FILL_MS) {
      return "Please take a moment to fill in the form, then try again.";
    }
    if (Number(answer.trim()) !== challenge.sum) {
      reset();
      return "Wrong answer to the security question. Please try the new one.";
    }
    return null;
  }, [answer, challenge.sum, honeypot, reset]);

  const field = (
    <>
      {/* Honeypot: hidden from humans, tempting for bots. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", top: "auto", width: 1, height: 1, overflow: "hidden" }}>
        <label>
          Website
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
          />
        </label>
      </div>
      <label>
        Security check: what is {challenge.a} + {challenge.b}?
        <input
          required
          inputMode="numeric"
          pattern="[0-9]*"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Your answer"
          autoComplete="off"
          aria-label={`Security check: what is ${challenge.a} plus ${challenge.b}?`}
        />
      </label>
    </>
  );

  return { field, validate, reset };
}
