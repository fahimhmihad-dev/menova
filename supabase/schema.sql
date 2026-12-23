-- Menova — Supabase schema
-- Run this once in Supabase Dashboard > SQL Editor, then copy
-- Project URL + anon key (+ service-role key for server) into Vercel env vars.

create extension if not exists pgcrypto;

-- Editable website content (single JSON document, key = 'site')
create table if not exists public.site_content (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Form submissions: newsletter / signup / contact, plus Support-chatbot
-- leads captured server-side in /api/chat (kind='chatbot', email optional).
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('newsletter', 'signup', 'contact', 'chatbot')),
  name text,
  email text,
  phone text,
  message text,
  plan text,
  created_at timestamptz not null default now()
);

-- Existing databases: allow chatbot leads without an email address.
alter table public.leads drop constraint if exists leads_kind_check;
alter table public.leads add constraint leads_kind_check
  check (kind in ('newsletter', 'signup', 'contact', 'chatbot'));
alter table public.leads alter column email drop not null;

alter table public.site_content enable row level security;
alter table public.leads enable row level security;

-- Public (anon) can READ site content so the landing page renders.
drop policy if exists "site_content public read" on public.site_content;
create policy "site_content public read"
  on public.site_content for select
  to anon, authenticated
  using (true);

-- Writes to site_content: no anon/authenticated policy = denied for those
-- roles. The Next.js server uses the SERVICE ROLE key (bypasses RLS) after
-- checking the admin session cookie, so only the admin panel can write.

-- Public can INSERT leads (forms), but cannot read/update/delete them.
drop policy if exists "leads public insert" on public.leads;
create policy "leads public insert"
  on public.leads for insert
  to anon, authenticated
  with check (true);

-- Lead reads/deletes happen server-side with the service-role key only.

-- Image uploads: public Storage bucket for admin-uploaded WebP images.
-- The browser converts every upload to WebP first (lib/image.ts); the
-- server (service-role key, admin session checked) writes here.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menova-images', 'menova-images', true, 5242880, array['image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/webp'];

drop policy if exists "menova-images public read" on storage.objects;
create policy "menova-images public read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'menova-images');
-- No public insert/update/delete policy: uploads happen server-side only.

-- Customer accounts (Supabase Auth) --------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text,
  email text,
  created_at timestamptz not null default now()
);
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  phone text,
  address text,
  plan text not null default 'trial',
  created_at timestamptz not null default now()
);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid references public.stores(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  price numeric not null default 0,
  stock int not null default 0,
  image_url text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
alter table public.stores enable row level security;
alter table public.products enable row level security;
drop policy if exists "profiles own" on public.profiles;
create policy "profiles own" on public.profiles for all to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "stores own" on public.stores;
create policy "stores own" on public.stores for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "products own" on public.products;
create policy "products own" on public.products for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- Customer product images: authenticated users upload WebP into menova-images
-- under their own folder (<uid>/...); public read policy already exists above.
drop policy if exists "menova-images customer upload" on storage.objects;
create policy "menova-images customer upload" on storage.objects for insert
  to authenticated
  with check (bucket_id = 'menova-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- Client portal (project-based agency model) ---------------------------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'My Website Project',
  package_name text,
  stage text not null default 'Consultation' check (stage in ('Consultation','Design','Development','Content','Review','Live')),
  stage_dates jsonb not null default '{}'::jsonb,
  next_step text,
  preview_url text, live_url text, client_admin_url text,
  domain text, domain_expiry date, hosting_expiry date,
  quote_total numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount numeric not null check (amount > 0),
  method text, note text,
  paid_at date not null default current_date,
  created_at timestamptz not null default now()
);
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  status text not null default 'open' check (status in ('open','replied','resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  sender text not null check (sender in ('client','admin')),
  body text not null,
  attachment_url text,
  created_at timestamptz not null default now()
);
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete set null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null, path text not null,
  size bigint, mime text,
  source text not null default 'client' check (source in ('client','menova')),
  created_at timestamptz not null default now()
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null, body text,
  kind text not null default 'update',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.project_feedback (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('approved','change_requested')),
  note text,
  created_at timestamptz not null default now()
);
alter table public.projects enable row level security;
alter table public.payments enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_messages enable row level security;
alter table public.files enable row level security;
alter table public.notifications enable row level security;
alter table public.project_feedback enable row level security;
-- Clients read own project/payments; admin writes via service-role API only.
drop policy if exists "projects own read" on public.projects;
create policy "projects own read" on public.projects for select to authenticated using (owner_id = auth.uid());
drop policy if exists "payments own read" on public.payments;
create policy "payments own read" on public.payments for select to authenticated using (owner_id = auth.uid());
drop policy if exists "tickets own" on public.tickets;
create policy "tickets own" on public.tickets for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "ticket_messages own read" on public.ticket_messages;
create policy "ticket_messages own read" on public.ticket_messages for select to authenticated using (owner_id = auth.uid());
drop policy if exists "ticket_messages client insert" on public.ticket_messages;
create policy "ticket_messages client insert" on public.ticket_messages for insert to authenticated with check (owner_id = auth.uid() and sender = 'client');
drop policy if exists "files own read" on public.files;
create policy "files own read" on public.files for select to authenticated using (owner_id = auth.uid());
drop policy if exists "files client insert" on public.files;
create policy "files client insert" on public.files for insert to authenticated with check (owner_id = auth.uid() and source = 'client');
drop policy if exists "files client delete" on public.files;
create policy "files client delete" on public.files for delete to authenticated using (owner_id = auth.uid() and source = 'client');
drop policy if exists "notifications own" on public.notifications;
create policy "notifications own" on public.notifications for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "feedback own" on public.project_feedback;
create policy "feedback own" on public.project_feedback for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- Private file bucket: clients access only their own <uid>/ folder;
-- admin deliverables are uploaded server-side (service role) into the
-- client's folder, so the client can download them with signed URLs.
insert into storage.buckets (id, name, public, file_size_limit)
values ('menova-files', 'menova-files', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;
drop policy if exists "menova-files own read" on storage.objects;
create policy "menova-files own read" on storage.objects for select to authenticated
  using (bucket_id = 'menova-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "menova-files own insert" on storage.objects;
create policy "menova-files own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'menova-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "menova-files own delete" on storage.objects;
create policy "menova-files own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'menova-files' and (storage.foldername(name))[1] = auth.uid()::text);

-- Admin invoices + settings (service-role only; RLS locked, no policies).
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text, client_name text, data jsonb not null,
  total numeric, currency text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table public.invoices enable row level security;
create table if not exists public.admin_settings (
  key text primary key, value jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
alter table public.admin_settings enable row level security;

-- Menova AI (/ai) daily quota counter (service-role only; RLS locked,
-- no policies). One row per Asia/Dhaka day; Google free tier ~500/day.
-- Run this in Supabase SQL editor (or via Management API) before launch;
-- the app fails gracefully to an in-memory estimate until it exists.
create table if not exists public.ai_usage (
  day date primary key,
  used integer not null default 0,
  updated_at timestamptz default now()
);
alter table public.ai_usage enable row level security;
create or replace function public.increment_ai_usage(p_day date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v integer;
begin
  insert into public.ai_usage (day, used) values (p_day, 1)
  on conflict (day) do update
    set used = ai_usage.used + 1, updated_at = now()
  returning used into v;
  return v;
end;
$$;
revoke execute on function public.increment_ai_usage(date) from public, anon, authenticated;
grant execute on function public.increment_ai_usage(date) to service_role;


-- Menova AI global self-learning knowledge (service-role only; RLS
-- locked, no policies). Verified public facts learned from web
-- grounding, with source + learned/expiry dates; refreshed when
-- stale. Never contains private user data (that lives per-account
-- in ai_memories).
create table if not exists public.ai_knowledge (
  id uuid primary key default gen_random_uuid(),
  topic_key text not null,
  topic text not null,
  fact text not null,
  source text not null,
  source_url text,
  learned_at timestamptz not null default now(),
  expires_at timestamptz not null,
  hit_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(topic_key, source)
);
alter table public.ai_knowledge enable row level security;
create index if not exists ai_knowledge_topic_key_idx on public.ai_knowledge(topic_key);
create index if not exists ai_knowledge_expires_idx on public.ai_knowledge(expires_at);

-- Self-learning policy (2026-12-23): validation confidence/source/date,
-- verified vs unverified vs conflicted separation, dedupe hash,
-- corroboration, feedback learning. User memories stay separate
-- (ai_memories, status 'user'); unverified/conflicted knowledge is
-- never injected into answers.
alter table public.ai_knowledge add column if not exists confidence integer not null default 75;
alter table public.ai_knowledge add column if not exists status text not null default 'verified';
alter table public.ai_knowledge add column if not exists fact_hash text;
alter table public.ai_knowledge add column if not exists corroboration_count integer not null default 1;
alter table public.ai_knowledge add column if not exists conflict_note text;
alter table public.ai_knowledge add column if not exists feedback_score integer not null default 0;
alter table public.ai_knowledge add column if not exists last_validated_at timestamptz;
alter table public.ai_memories add column if not exists confidence integer not null default 90;
alter table public.ai_memories add column if not exists source text not null default 'user';
alter table public.ai_memories add column if not exists status text not null default 'user';
create table if not exists public.ai_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid, user_email text, rating integer not null,
  prompt text, reply text, correction text,
  status text not null default 'unverified',
  created_at timestamptz not null default now()
);
alter table public.ai_feedback enable row level security;
create index if not exists ai_knowledge_status_idx on public.ai_knowledge(status);
create index if not exists ai_knowledge_hash_idx on public.ai_knowledge(fact_hash);
create index if not exists ai_feedback_created_idx on public.ai_feedback(created_at desc);

-- Self-learning roadmap gaps (2026-12-23): confidence gate
-- (>=90 auto-approve / 65-89 quarantine / <65 reject), source
-- registry credibility (lib/learning-policy.ts), learning_events
-- audit log, hybrid shared-verified + private per-user memory.
-- No model-weight training: learning is retrieval + memory only.
create table if not exists public.learning_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  decision text not null,
  topic_key text,
  topic text,
  source text,
  source_url text,
  confidence integer,
  status text,
  reason text,
  fact_hash text,
  knowledge_id uuid,
  user_id uuid,
  metadata jsonb,
  created_at timestamptz not null default now()
);
alter table public.learning_events enable row level security;
create index if not exists learning_events_created_idx on public.learning_events(created_at desc);
create index if not exists learning_events_decision_idx on public.learning_events(decision);
create index if not exists learning_events_topic_key_idx on public.learning_events(topic_key);
create index if not exists learning_events_type_idx on public.learning_events(event_type);
-- Reclassify existing knowledge under the 90/65 gate: facts approved
-- under the old >=70 rule move to quarantine until corroborated.
update public.ai_knowledge set status = 'quarantined', updated_at = now()
  where status = 'verified' and confidence < 90;
update public.ai_knowledge set status = 'quarantined', updated_at = now()
  where status = 'unverified' and confidence >= 65 and confidence < 90;
update public.ai_knowledge set status = 'verified', updated_at = now()
  where status in ('quarantined','unverified') and confidence >= 90;

-- Menova AI deletion workflow (2026-12-23): user-requested data
-- deletion with auth verification, memory/feedback/event deletion,
-- client cache clear, training-dataset exclusion, audit log, and
-- success only after counts verify zero (lib/ai-deletion.ts).
create table if not exists public.deletion_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  user_email text,
  scope text not null,
  requested_via text not null default 'chat',
  status text not null,
  verified boolean not null default false,
  counts_before jsonb,
  counts_after jsonb,
  steps jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.deletion_audit_log enable row level security;
create index if not exists deletion_audit_user_idx on public.deletion_audit_log(user_id);
create index if not exists deletion_audit_created_idx on public.deletion_audit_log(created_at desc);
create table if not exists public.ai_training_exclusions (
  user_id uuid primary key,
  reason text,
  excluded_at timestamptz not null default now()
);
alter table public.ai_training_exclusions enable row level security;

-- Improvement roadmap gaps (2026-12-23): internet-research source
-- metadata (title/url/published/retrieved) + multi-source
-- corroboration evidence, automated benchmark runs, security
-- event log. All service-role only (RLS locked, no policies).
alter table public.ai_knowledge add column if not exists source_title text;
alter table public.ai_knowledge add column if not exists source_published_at timestamptz;
alter table public.ai_knowledge add column if not exists retrieved_at timestamptz;
alter table public.ai_knowledge add column if not exists corroborating_sources jsonb not null default '[]'::jsonb;
create table if not exists public.benchmark_runs (
  id uuid primary key default gen_random_uuid(),
  passed integer not null,
  total integer not null,
  score integer not null,
  results jsonb not null default '[]'::jsonb,
  duration_ms integer,
  created_at timestamptz not null default now()
);
alter table public.benchmark_runs enable row level security;
create index if not exists benchmark_runs_created_idx on public.benchmark_runs(created_at desc);
create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  severity text not null default 'medium',
  user_id uuid,
  user_email text,
  route text,
  reason text,
  metadata jsonb,
  created_at timestamptz not null default now()
);
alter table public.security_events enable row level security;
create index if not exists security_events_created_idx on public.security_events(created_at desc);
create index if not exists security_events_type_idx on public.security_events(event_type);
create index if not exists security_events_severity_idx on public.security_events(severity);
