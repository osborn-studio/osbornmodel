-- F0: additive, append-only evidence on the existing model run history.
create table public.trial_run_events (
  id uuid primary key,
  run_id uuid not null references public.model_runs(id),
  user_id uuid not null references auth.users(id),
  kind text not null check (kind in ('export', 'feedback')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(payload) = 'object' and coalesce(payload->>'kind' = kind, false))
);
create index trial_run_events_owner_run on public.trial_run_events(user_id, run_id, created_at);
alter table public.trial_run_events enable row level security;
-- Browser clients may read their evidence but cannot manufacture trusted events.
revoke all on public.trial_run_events from anon, authenticated, service_role;
grant select on public.trial_run_events to authenticated;
grant select, insert on public.trial_run_events to service_role;
create policy trial_events_self on public.trial_run_events for select to authenticated
using (user_id = auth.uid() and exists (
  select 1 from public.model_runs r where r.id = run_id and r.user_id = auth.uid()
));
