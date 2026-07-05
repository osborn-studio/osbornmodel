-- supabase/migrations/0004_memory.sql — 每用户私有内容记忆（FTS 现用，vector 预留）。
create extension if not exists vector;
create table memory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('model_run','report','search')),
  title text not null,
  content jsonb not null default '{}',
  source_ref text,
  embedding vector(1024),
  fts tsvector generated always as (to_tsvector('simple', title || ' ' || coalesce(content->>'text',''))) stored,
  created_at timestamptz not null default now()
);
create index memory_items_user_idx on memory_items(user_id, created_at desc);
create index memory_items_fts_idx on memory_items using gin(fts);
alter table memory_items enable row level security;
create policy memory_self on memory_items for all using (user_id = auth.uid()) with check (user_id = auth.uid());
