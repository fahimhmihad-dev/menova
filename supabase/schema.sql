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

-- Form submissions: newsletter / signup / contact
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('newsletter', 'signup', 'contact')),
  name text,
  email text not null,
  phone text,
  message text,
  plan text,
  created_at timestamptz not null default now()
);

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
