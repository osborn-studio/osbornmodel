-- 0007_model_runs_rehearsal.sql — forward-only compensation for 0007_model_runs.sql.
--
-- ⚠️  ISOLATED / LOCAL ENVIRONMENTS ONLY.  NEVER RUN IN PRODUCTION.
--
-- Contract (spec §12.1 step 7 "forward-only recovery script or compensating migration
-- tested on a production-like clone; no destructive down migration runs in production"):
--   * This script does NOT DROP any table, index, policy, function, or column added by
--     0007. Tables and their data survive rehearsal so replay history stays intact.
--   * It NEUTRALIZES the write paths (RPCs revoked from authenticated) and BLOCKS the
--     seeded release rows so a re-run of downstream flows on a rehearsal DB does not
--     silently accept new writes against the compensated state.
--   * To re-enable, re-run 0007_model_runs.sql — it is idempotent and will restore
--     grants, policies, and seed rows.
--
-- Rehearsal invocation (example, LOCAL only):
--     supabase db reset && \
--     psql "$LOCAL_DB_URL" -f supabase/migrations/0007_model_runs.sql && \
--     psql "$LOCAL_DB_URL" -f supabase/rehearsal/0007_model_runs_rehearsal.sql
--
-- Rehearsal assertions (run after this file):
--   * `select has_function_privilege('authenticated', 'record_model_run(…)', 'EXECUTE')`
--     returns false.
--   * `select count(*) from model_versions where status = 'blocked'` = 5.
--   * `select count(*) from model_runs`   is unchanged.
--   * `select count(*) from run_events`   is unchanged.

do $$
begin
  if current_setting('server_version_num')::int < 130000 then
    raise notice 'run this on the same major PG version as production';
  end if;
end $$;

-- 1) Neutralize write RPCs (revoke, do NOT drop; re-running 0007 restores the grants).
revoke execute on function record_model_run(text,text,text,jsonb,jsonb,jsonb,jsonb,
  text,text,text,text,text,text,text,jsonb,jsonb,text,text,jsonb,uuid,text,text,text,text,text,text)
  from authenticated;
revoke execute on function admin_read_run(uuid, text, text) from authenticated;

-- 2) Block the five seeded active releases without destroying them. The version-freeze
--    trigger permits status changes; the one-active partial index frees up for a future
--    re-activation (or a fresh 0007 re-run, which is a no-op on conflict).
update model_versions
   set status = 'blocked'
 where status = 'active'
   and model_id in ('blth-dcf','msm','dc-idc','logistics-dev-core','income-hold');

-- 3) Rehearsal audit trail — append (never modify) a marker so operators can distinguish
--    a compensated DB from a fresh one during post-rehearsal inspection.
insert into run_events (actor_type, event_type, detail)
  values ('system', 'rehearsal.compensation_applied',
          jsonb_build_object('migration', '0007_model_runs.sql',
                             'note', 'RPC execute revoked; seeded versions set to blocked; no DROP'));
