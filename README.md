# Menova — eCommerce Store Builder (Next.js + Supabase + EPS-ready)

Clean SaaS landing page + admin panel for **Menova**, built for Vercel hosting
with Supabase as the backend. EPS Payment Gateway integration is stubbed in
`lib/payments/eps.ts` and activates when Fahim supplies API docs + keys.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill what you have; app also runs in demo mode without keys
npm run dev                  # http://localhost:3000  (admin at /admin)
```

Demo admin login (local only, when env vars unset): `admin@menova` / `menova123`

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

## EPS Payment Gateway (TODO when docs/keys arrive)

`lib/payments/eps.ts` has the typed interface (`createPayment`, `verifyPayment`)
and env-driven config. Confirm from official EPS docs and fill the marked TODOs:
base URL, auth/signature scheme, create-payment + verify endpoint paths/payloads,
IPN/callback format. Checkout UI already calls `POST /api/checkout` and shows
"EPS payment gateway is coming soon" while unconfigured. No EPS endpoint in the
code is confirmed fact yet.

## Admin panel

`/admin` — login, then edit hero/stats/steps, pricing plans, FAQ (add/edit/delete/reorder),
footer/company, integrations, brand name/accent color/trial days/announcement, view/delete
leads (newsletter/signup/contact), reset to defaults. Saves reflect on the landing page
immediately. Stats and prices ship as placeholders — replace with real numbers before launch.

## Structure

```
app/            landing (page.tsx), admin/, api/ (content, leads, auth, checkout)
components/     Landing.tsx (all landing sections + interactions, EN/BN toggle)
lib/            defaults, store (Supabase + demo fallback), auth, payments/eps.ts
supabase/       schema.sql
```
