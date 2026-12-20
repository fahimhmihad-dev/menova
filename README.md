# Menova — eCommerce Store Builder (Next.js + Supabase + EPS-ready)

Clean SaaS landing page + admin panel for **Menova**, live at https://menovabuilds.vercel.app/ (primary domain), built for Vercel hosting
with Supabase as the backend. EPS Payment Gateway integration is stubbed in
`lib/payments/eps.ts` and activates when Fahim supplies API docs + keys.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill what you have; app also runs in demo mode without keys
npm run dev                  # http://localhost:3000  (admin at /admin)
```

Admin login uses `ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH` from env vars. In production there is no demo fallback — set a strong, unique admin password hash in Vercel before launch, and never reuse a password that appeared in docs, chat, or git history.

## Deploy on Vercel

1. Import this GitHub repo in Vercel (framework preset: Next.js, root directory: repo root).
2. Add the environment variables below (Settings → Environment Variables).
3. Deploy. Every push to `main` auto-deploys.

## Supabase setup (backend / data store)

1. Create a project at supabase.com.
2. SQL Editor → paste and run `supabase/schema.sql` (creates `site_content` + `leads` with RLS:
   public read of content, public insert of leads, writes only via the server service-role key).
3. Project Settings → API: copy **Project URL**, **anon key**, **service_role key** into Vercel env vars.
4. Redeploy. Admin edits + leads now persist in Supabase. Without these vars the site runs on
   seeded defaults in demo mode (edits reset on restart).

## Environment variables (Vercel)

| Variable | Where | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Settings → API | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Settings → API | public |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API | **server only, secret** |
| `ADMIN_EMAIL` | you choose | admin login email |
| `ADMIN_PASSWORD_HASH` | SHA-256 hex of admin password | generate: `node -e "console.log(require('crypto').createHash('sha256').update('YOUR_PASSWORD').digest('hex'))"` |
| `ADMIN_SESSION_SECRET` | long random string | signs admin session cookie |
| `EPS_BASE_URL`, `EPS_API_KEY`, `EPS_SECRET`, `EPS_MERCHANT_ID` | EPS (later) | checkout stays "coming soon" until set |
| `EPS_SUCCESS_URL`, `EPS_FAIL_URL`, `EPS_CANCEL_URL` | EPS (later) | redirect URLs |
| `AI_API_KEY` | OpenAI or compatible provider (optional) | Support chatbot AI answers; **server only** |
| `AI_BASE_URL`, `AI_MODEL` | optional | default `https://api.openai.com/v1`, `gpt-4o-mini` |

## EPS Payment Gateway (TODO when docs/keys arrive)

`lib/payments/eps.ts` has the typed interface (`createPayment`, `verifyPayment`)
and env-driven config. Confirm from official EPS docs and fill the marked TODOs:
base URL, auth/signature scheme, create-payment + verify endpoint paths/payloads,
IPN/callback format. Checkout UI already calls `POST /api/checkout` and shows
"EPS payment gateway is coming soon" while unconfigured. No EPS endpoint in the
code is confirmed fact yet.

## Admin panel

`/admin` — login, then edit hero/stats/steps, packages (no prices shown — contact-for-price, project-based quote; no monthly subscription), FAQ (add/edit/delete/reorder),
footer/company, integrations, brand name/accent color/announcement, view/delete
leads (newsletter/signup/contact), reset to defaults. Saves reflect on the landing page
immediately. Stats and prices ship as placeholders — replace with real numbers before launch.

## Structure

```
app/            landing (page.tsx), admin/, api/ (content, leads, auth, checkout)
components/     Landing.tsx (all landing sections + interactions, EN/BN toggle)
lib/            defaults, store (Supabase + demo fallback), auth, payments/eps.ts
supabase/       schema.sql
```

## Brand & images (WebP everywhere)

Logo palette sampled from Fahim's logo: orange `#ea481d`, blue `#1c73a4`, deep navy `#0f2f4a`.
Brand assets are served at `/brand/*` (embedded base64 in `lib/brand-assets.ts`,
route `app/brand/[name]/route.ts`) as trimmed WebP: `logo.webp` (header/footer),
`logo-dark.webp` (dark CTA + admin sidebar), `logo-stacked.webp` (admin login / OG image),
`icon.webp` (favicon). Source PNGs were ~181–223KB at 2000×2000; shipped WebPs are ~12–36KB.

**Future image uploads are automatically web-format:** in the admin panel, any image field
(Admin → Settings → Brand logo override, via the reusable `components/ImageUpload.tsx`)
resizes the picked image (max 1600px, logo 1200px) and converts it to WebP (quality 0.82)
in the browser with `lib/image.ts`, then `POST /api/upload` (admin-session protected,
WebP-only, ≤5MB) stores it in the public Supabase Storage bucket **`menova-images`** and
returns the public URL. One-time setup: run the storage section at the end of
`supabase/schema.sql` (creates the bucket + public-read policy). `next.config.mjs` serves
AVIF/WebP and allows `*.supabase.co` storage images.

## Support chatbot

Floating **Support** bubble (bottom-right) opens a branded chat panel with quick-question
chips (Packages & price / Free consultation / Payment methods / How to start), typing indicator and a
callback lead form when it can't answer (saved to Admin → Leads as a contact lead).

- **Built-in brain (default, no key needed):** `lib/support-bot.ts` answers packages & price (never quotes amounts), consultation,
  bKash/Nagad/EPS payment, Pathao/Steadfast delivery, how to start, landing page, custom
  site/domain, features and contact — from live site content, so admin edits reflect in
  answers. Understands English, Bangla script and Banglish keywords (dam/koto, kivabe…).
  Greeting + fallback text are editable in Admin → Settings → Support chatbot.
- **AI layer (optional):** set `AI_API_KEY` in Vercel (any OpenAI-compatible endpoint via
  `AI_BASE_URL` / `AI_MODEL`) and `POST /api/chat` answers with a Menova system prompt +
  recent history, server-side only. Any AI error falls back to the built-in answers.

## Client portal
Menova builds websites for clients (project-based price after contact, no
subscription). Clients log in at `/login` → `/dashboard` client portal:
project timeline (Consultation→Design→Development→Content→Review→Live),
preview feedback (approve / request change), quote & payment history with
printable invoice, support tickets, file upload/download, website/domain/
hosting info with expiry warnings, and in-portal notifications.
Admin manages everything in `/admin` → **Clients** (create project, stage,
quote, record payments, reply tickets, upload deliverables); updates create
client notifications automatically. Admin portal API requires
`SUPABASE_SERVICE_ROLE_KEY`. Optional notification email: set
`RESEND_API_KEY` + `EMAIL_FROM` in Vercel; without them, in-portal
notifications still work. Run the client-portal section of
`supabase/schema.sql` (projects/payments/tickets/ticket_messages/files/
notifications/project_feedback + private `menova-files` bucket) once.
