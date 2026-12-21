/** Lightweight bot protection for signup forms (no external keys).
 *  Math captcha + honeypot + minimum fill time are enforced client-side
 *  in components/BotCheck.tsx; this module holds the shared disposable
 *  email blocklist. NOTE: this stops casual bots only — real protection
 *  (Cloudflare Turnstile / hCaptcha) needs site keys from Fahim later. */

const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com",
  "airmail.cc", "anonbox.net", "burnermail.io", "byom.de",
  "dispostable.com", "dropmail.me", "emailondeck.com", "fakeinbox.com",
  "fakemail.net", "getairmail.com", "getnada.com", "grr.la",
  "guerrillamail.com", "guerrillamail.net", "guerrillamail.org",
  "guerrillamailblock.com", "inboxkitten.com", "jetable.org",
  "mailcatch.com", "maildrop.cc", "mailinator.com", "mailinator.net",
  "mailnesia.com", "mailsac.com", "mintemail.com", "moakt.com",
  "mohmal.com", "mytemp.email", "nada.email", "sharklasers.com",
  "spam4.me", "spambox.us", "spamgourmet.com", "temp-mail.org",
  "tempail.com", "tempinbox.com", "tempmail.com", "tempmail.net",
  "tempmailaddress.com", "tempr.email", "throwawaymail.com",
  "trashmail.com", "trashmail.net", "yopmail.com", "yopmail.net",
  "yopmail.fr", "guerrillamail.info", "pokemail.net", "spam.la",
  "tmail.ws", "tmpmail.net", "tmpmail.org", "vsimcard.com",
  "wegwerfmail.de", "wegwerfmail.net", "zetmail.com",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() || "";
  return DISPOSABLE_DOMAINS.has(domain);
}

export const DISPOSABLE_EMAIL_ERROR =
  "Please use a real email address. Temporary email addresses are not allowed.";
