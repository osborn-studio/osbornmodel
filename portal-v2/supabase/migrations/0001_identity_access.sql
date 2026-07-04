create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  tier text not null default 'free' check (tier in ('free','pro','admin')),
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);
create table if not exists entitlements (
  tier text not null, resource_kind text not null, resource_id text not null,
  primary key (tier, resource_kind, resource_id)
);
create table if not exists usage (
  user_id uuid references auth.users(id) on delete cascade,
  period date not null default current_date,
  searches int not null default 0, computes int not null default 0,
  primary key (user_id, period)
);
create or replace function is_admin() returns boolean language sql security definer stable as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;
alter table profiles enable row level security;
alter table entitlements enable row level security;
alter table usage enable row level security;
create policy profiles_self_read on profiles for select using (id = auth.uid() or is_admin());
create policy profiles_admin_write on profiles for update using (is_admin());
create policy entitlements_read on entitlements for select using (auth.role() = 'authenticated');
create policy usage_self on usage for all using (user_id = auth.uid()) with check (user_id = auth.uid());
