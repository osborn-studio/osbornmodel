-- ISOLATED / LOCAL ENVIRONMENTS ONLY. NEVER RUN IN PRODUCTION.
-- Forward-only compensation: preserve all schema/data and neutralize only the
-- callable history/replay functions introduced by 0009.

revoke execute on function public.list_own_model_runs(text,timestamptz,timestamptz,timestamptz,uuid,integer)
  from authenticated;
revoke execute on function public.admin_list_model_runs(uuid,text,text,timestamptz,timestamptz,timestamptz,uuid,integer,text)
  from service_role;
revoke execute on function public.record_model_replay(uuid,uuid,text,text,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text,text,text,text)
  from service_role;
revoke execute on function public.consume_run_api_rate_limit(uuid,text,integer,integer)
  from service_role;

insert into public.run_events (actor_type, event_type, detail)
values ('system', 'rehearsal.compensation_applied',
  jsonb_build_object('migration', '0009_model_run_history_replay.sql',
    'note', 'history/replay RPC execute revoked; columns and all run evidence preserved; no DROP'));
