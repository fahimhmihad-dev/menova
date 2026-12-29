# Menova email service setup (signup verification + password reset)

Status 2026-12-29: code ready, custom SMTP NOT yet configured (needs Fahim's
Resend account + API key — never send the key in chat). Email confirmation is
still OFF (`mailer_autoconfirm=true`) on purpose: turning it on before SMTP
works would lock new signups out. Built-in Supabase mail is limited to
2 emails/hour and team members only, and template editing is blocked until
custom SMTP is set (verified via Management API 2026-12-29).

## Chosen provider: Resend (free)
- Free: 3,000 emails/month, 100/day, custom domain, no card.
- Already the planned provider in code (`RESEND_API_KEY` / `EMAIL_FROM` in
  `app/api/admin/clients/route.ts` for portal notifications).

## Fahim's exact steps (~10 min)
1. resend.com → sign up (free) with fahimhmihad@gmail.com.
2. Domains → Add Domain → `menovabuilds.xyz` (root domain, so sender can be
   `no-reply@menovabuilds.xyz`).
3. Resend shows DNS records. Add them in Cloudflare → menovabuilds.xyz →
   DNS → Records, exactly as shown (values are generated per account, copy
   from Resend, do not invent):
   - TXT `resend._domainkey` → DKIM public key (`p=...`) — DNS only.
   - MX `send` → `feedback-smtp.<region>.amazonses.com`, priority 10.
   - TXT `send` → `v=spf1 include:amazonses.com ~all` (SPF).
   (Resend's "Sign in to Cloudflare" button can add these automatically.)
4. Also add DMARC (not from Resend): TXT `_dmarc` →
   `v=DMARC1; p=none; rua=mailto:contact@menovabuilds.xyz`
5. Back in Resend → Verify DNS Records → wait for Verified (minutes).
6. Resend → API Keys → Create API Key → name `menova-supabase-smtp`,
   permission **Sending access**. Copy the `re_...` key once.
7. Supabase Dashboard → project → Authentication → Emails → SMTP Settings →
   Enable Custom SMTP:
   - Sender email: `no-reply@menovabuilds.xyz`
   - Sender name: `Menova`
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend` (literally this word)
   - Password: the `re_...` API key
   - Minimum interval: `60`
   Save.
8. Same key in Vercel → Menova project → Settings → Environment Variables:
   `RESEND_API_KEY` = the key, `EMAIL_FROM` = `Menova <no-reply@menovabuilds.xyz>`
   → Redeploy. (Portal notification emails then work too.)
9. Tell Muse "SMTP done" → Muse will: apply branded templates
   (`supabase/email-templates.json`), turn email confirmation ON, raise
   `rate_limit_email_sent`, and test signup + reset end to end.

## Receiving mail at contact@menovabuilds.xyz (separate, free)
Cloudflare → menovabuilds.xyz → Email → Email Routing → Enable →
route `contact@menovabuilds.xyz` → fahimhmihad@gmail.com
(adds MX/SPF automatically; note: if Email Routing SPF conflicts with the
`send` SPF above they are on different names, so both can coexist).

## Already done in code
- `/forgot-password` page + "Forgot password?" link on /login.
- `/reset-password` page (email link lands here, sets new password).
- Signup passes `emailRedirectTo` → `/login` after confirmation.
- Branded confirmation/recovery/magic-link/email-change templates prepared in
  `supabase/email-templates.json` (apply after SMTP — Supabase blocks template
  edits on free tier with default provider).
- Supabase `site_url` = https://menovabuilds.xyz, redirect allow list includes
  xyz + www + vercel domains.

## Order warning
Do NOT enable email confirmation before step 7 verifies and a test mail
arrives. Also menovabuilds.xyz must be added to the Vercel project first
(403 until then), otherwise confirmation/reset links land on a dead domain.
