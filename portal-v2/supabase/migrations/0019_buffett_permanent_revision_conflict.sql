-- 0019: optimistic application conflicts are permanent for the submitted revision.
-- SQLSTATE 40001 means transient database serialization failure, causing some
-- PostgREST versions to retry the same impossible CAS until the gateway times out.
-- PT409 preserves the response shape/message and yields an immediate HTTP 409.
-- All ownership, CAS and immutable replay behavior is retained. No row rewrite.
begin;

create or replace function transition_buffett_workflow_run(
  p_user_id          uuid,
  p_run_id           uuid,
  p_expected_revision bigint,
  p_next_revision     bigint,
  p_idempotency_key   text,
  p_payload_hash      text,
  p_action            jsonb,
  p_resulting_state   jsonb
) returns table (
  run_id          uuid,
  resulting_state jsonb,
  revision        bigint,
  deduplicated    boolean
) language plpgsql security definer set search_path = '' as $$
declare
  v_current_revision bigint;
  v_replay_state     jsonb;
  v_replay_revision  bigint;
  v_replay_hash      text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'transition_buffett_workflow_run requires service_role' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (
    select 1 from public.profiles where id = p_user_id and status = 'active'
  ) then
    raise exception 'transition_buffett_workflow_run requires an active server-derived owner'
      using errcode = '22023';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_next_revision is null or p_next_revision < 0 then
    raise exception 'transition_buffett_workflow_run: revisions must be nonnegative' using errcode = '22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key = '' then
    raise exception 'transition_buffett_workflow_run: p_idempotency_key is required' using errcode = '22023';
  end if;

  -- (2) PRE-LOCK idempotency resolution FIRST: select the immutable
  -- transition row (owner-scoped) before any lock or revision check.
  select t.resulting_state, t.revision, t.payload_hash
    into v_replay_state, v_replay_revision, v_replay_hash
    from public.workflow_transitions t
    join public.workflow_runs r on r.id = t.run_id
   where t.run_id = p_run_id
     and t.idempotency_key = p_idempotency_key
     and r.user_id = p_user_id
     and r.workflow_id = 'buffett-system-flow';
  if v_replay_state is not null then
    if v_replay_hash is distinct from p_payload_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: transition key already belongs to another payload'
        using errcode = '23505';
    end if;
    -- Exact replay: the stored immutable resulting_state is returned even
    -- with a stale expectedRevision (payload conflict beats revision conflict).
    return query select p_run_id, v_replay_state, v_replay_revision, true;
    return;
  end if;

  -- (3) Owner-scoped row lock. Cross-owner run ids fall through to NOT_FOUND —
  -- indistinguishable from a missing run (owner-only not-found semantics).
  select r.revision into v_current_revision from public.workflow_runs r
   where r.id = p_run_id and r.user_id = p_user_id and r.workflow_id = 'buffett-system-flow'
   for update;
  if v_current_revision is null then
    raise exception 'WORKFLOW_RUN_NOT_FOUND' using errcode = 'P0002';
  end if;

  -- (4) POST-LOCK idempotency RE-resolution (lock-window race): a same-key
  -- competitor can commit while this transaction waited on the FOR UPDATE
  -- lock. The second resolution must return the exact immutable replay or
  -- raise the payload conflict BEFORE CAS.
  select t.resulting_state, t.revision, t.payload_hash
    into v_replay_state, v_replay_revision, v_replay_hash
    from public.workflow_transitions t
   where t.run_id = p_run_id
     and t.idempotency_key = p_idempotency_key;
  if v_replay_state is not null then
    if v_replay_hash is distinct from p_payload_hash then
      raise exception 'IDEMPOTENCY_CONFLICT: transition key already belongs to another payload'
        using errcode = '23505';
    end if;
    return query select p_run_id, v_replay_state, v_replay_revision, true;
    return;
  end if;

  -- (5) CAS on expected revision.
  if v_current_revision is distinct from p_expected_revision then
    raise exception 'WORKFLOW_REVISION_CONFLICT: expected %, current %', p_expected_revision, v_current_revision
      using errcode = 'PT409';
  end if;

  -- (6) Linear revision progression + state identity consistency.
  if p_next_revision <> p_expected_revision + 1 then
    raise exception '0015 postcondition guard: nextRevision must equal expectedRevision + 1'
      using errcode = '22023';
  end if;
  if p_resulting_state ->> 'runId' is distinct from p_run_id::text then
    raise exception '0015 postcondition guard: resulting state runId must equal run id'
      using errcode = '22023';
  end if;
  if coalesce((p_resulting_state ->> 'revision')::bigint, -1) <> p_next_revision then
    raise exception '0015 postcondition guard: resulting state revision must equal nextRevision'
      using errcode = '22023';
  end if;

  -- (7) Atomic update + append.
  update public.workflow_runs r
     set state = p_resulting_state,
         revision = p_next_revision,
         updated_at = now()
   where r.id = p_run_id and r.user_id = p_user_id and r.revision = p_expected_revision;
  if not found then
    raise exception 'WORKFLOW_REVISION_CONFLICT: CAS update lost the race' using errcode = 'PT409';
  end if;

  insert into public.workflow_transitions (
    run_id, user_id, revision, idempotency_key, payload_hash, action, resulting_state, created_at
  ) values (
    p_run_id, p_user_id, p_next_revision, p_idempotency_key, p_payload_hash, p_action,
    p_resulting_state, now()
  )
  on conflict on constraint workflow_transitions_run_id_idempotency_key_key do nothing;

  if not exists (
    select 1 from public.workflow_transitions t2
     where t2.run_id = p_run_id and t2.revision = p_next_revision
       and t2.idempotency_key = p_idempotency_key
  ) then
    raise exception '0015 postcondition guard: transition row missing after insert';
  end if;
  if not exists (
    select 1 from public.workflow_runs r3
     where r3.id = p_run_id and r3.user_id = p_user_id and r3.revision = p_next_revision
       and r3.state is not distinct from p_resulting_state
  ) then
    raise exception '0015 postcondition guard: run state/revision mismatch after transition';
  end if;

  -- First success: the inserted immutable state is the RPC result.
  return query select p_run_id, p_resulting_state, p_next_revision, false;
end $$;

revoke execute on function public.transition_buffett_workflow_run(uuid, uuid, bigint, bigint, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.transition_buffett_workflow_run(uuid, uuid, bigint, bigint, text, text, jsonb, jsonb) to service_role;

commit;
