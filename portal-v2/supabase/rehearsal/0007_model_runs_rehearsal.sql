-- 0007_model_runs_rehearsal.sql — forward-only compensation for 0007_model_runs.sql.
--
-- ⚠️  ISOLATED / LOCAL ENVIRONMENTS ONLY.  NEVER RUN IN PRODUCTION.
--
-- Contract (spec §12.1 step 7 "forward-only recovery script or compensating migration
-- tested on a production-like clone; no destructive down migration runs in production"):
--   * This script does NOT DROP any table, index, policy, function, or column added by
--     0007. Tables and their data survive rehearsal so replay history stays intact.
--   * It NEUTRALIZES the service-only write/read paths. It intentionally leaves model
--     release status untouched so version/replay metadata remains truthful.
--   * To re-enable, re-run 0007_model_runs.sql — it is idempotent and will restore
--     grants, policies, and seed rows.
--
-- Rehearsal invocation (example, LOCAL only):
--     supabase db reset && \
--     psql "$LOCAL_DB_URL" -f supabase/migrations/0007_model_runs.sql && \
--     psql "$LOCAL_DB_URL" -f supabase/rehearsal/0007_model_runs_rehearsal.sql
--
-- Rehearsal assertions (run after this file):
--   * `select has_function_privilege('service_role', 'record_model_run(…)', 'EXECUTE')`
--     returns false.
--   * active `model_versions` rows are unchanged.
--   * `select count(*) from model_runs`   is unchanged.
--   * `select count(*) from run_events`   is unchanged.

do $$
begin
  if current_setting('server_version_num')::int < 130000 then
    raise notice 'run this on the same major PG version as production';
  end if;
end $$;

-- 1) Neutralize write RPCs (revoke, do NOT drop; re-running 0007 restores the grants).
revoke execute on function record_model_run(uuid,text,text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  from service_role;
revoke execute on function admin_read_run(uuid, uuid, text, text) from service_role;

-- 3) Rehearsal audit trail — append (never modify) a marker so operators can distinguish
--    a compensated DB from a fresh one during post-rehearsal inspection.
insert into run_events (actor_type, event_type, detail)
  values ('system', 'rehearsal.compensation_applied',
          jsonb_build_object('migration', '0007_model_runs.sql',
                             'note', 'service-role RPC execute revoked; release metadata unchanged; no DROP'));
