-- 0006_policy_hardening.sql — 事务硬化（RA-3 遗留的 S2/S3 + owner item 5/7 的解锁条件）。
-- 1) admin_audit_events 真 append-only（触发器拒绝 UPDATE/DELETE，此前仅靠「无写策略」的约定）。
-- 2) 四个策略变更收进单事务 RPC（mutation + audit 原子化，消灭 compensated-mutation 的孤儿边缘）。
-- 3) 特权 skill ≤2 持有者上限在 DB 内以 advisory 事务锁强制（消灭 count-then-write TOCTOU）。
-- 仅 service_role 可执行这些函数（policy-service 是唯一调用方，checker N1 的 DB 面）。

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. 审计表 append-only
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function audit_events_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'admin_audit_events is append-only';
end $$;
drop trigger if exists audit_append_only_trg on admin_audit_events;
create trigger audit_append_only_trg before update or delete on admin_audit_events
  for each row execute function audit_events_append_only();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. 事务型策略 RPC（每个函数体 = 一个事务：变更与审计要么都发生要么都不发生）
--    语义与 policy-service 现行为对齐：approve/reject 不要求目标存在（update 0 行也审计）；
--    grant 重复插入让唯一约束自然报错（上层映射 MUTATION_FAILED）；revoke 幂等（删 0 行也审计）。
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function policy_approve_registration(p_target uuid, p_actor uuid, p_correlation text default null)
returns uuid language plpgsql as $$
declare v_audit uuid;
begin
  update profiles set status = 'active' where id = p_target;
  insert into admin_audit_events (event_type, actor, subject_user_id, purpose_code, detail)
    values ('registration_approved', p_actor, p_target, null, jsonb_build_object('correlation_id', p_correlation))
    returning id into v_audit;
  return v_audit;
end $$;

create or replace function policy_reject_registration(p_target uuid, p_actor uuid, p_correlation text default null)
returns uuid language plpgsql as $$
declare v_audit uuid;
begin
  update profiles set status = 'rejected' where id = p_target;
  insert into admin_audit_events (event_type, actor, subject_user_id, purpose_code, detail)
    values ('registration_rejected', p_actor, p_target, null, jsonb_build_object('correlation_id', p_correlation))
    returning id into v_audit;
  return v_audit;
end $$;

create or replace function policy_grant(
  p_target uuid, p_kind text, p_id text, p_effect text, p_actor uuid, p_correlation text default null
) returns uuid language plpgsql as $$
declare v_audit uuid;
begin
  -- 特权能力 ≤2 持有者：advisory 事务锁串行化同一能力的并发授予（真不变量，替代 TS 的 best-effort）。
  if p_effect = 'allow' and p_kind = 'skill' and p_id in ('access.manage', 'audit.read', 'run.read_all') then
    perform pg_advisory_xact_lock(hashtext('privileged_skill_cap:' || p_id));
    if not exists (
         select 1 from access_grants
         where resource_kind = 'skill' and resource_id = p_id and effect = 'allow' and subject_user_id = p_target
       )
       and (
         select count(distinct subject_user_id) from access_grants
         where resource_kind = 'skill' and resource_id = p_id and effect = 'allow'
       ) >= 2 then
      raise exception 'DENY_PRIVILEGED_SKILL_CAP';
    end if;
  end if;
  -- 幂等：对既有持有者 re-grant 不报错（audit 照写，标记 idempotent）。
  insert into access_grants (subject_user_id, resource_kind, resource_id, effect, origin, granted_by)
    values (p_target, p_kind, p_id, p_effect, 'admin_api', p_actor)
    on conflict (subject_user_id, resource_kind, resource_id, effect) do nothing;
  insert into admin_audit_events (event_type, actor, subject_user_id, purpose_code, detail)
    values ('grant_created', p_actor, p_target, null,
            jsonb_build_object('resource_kind', p_kind, 'resource_id', p_id, 'effect', p_effect, 'correlation_id', p_correlation))
    returning id into v_audit;
  return v_audit;
end $$;

create or replace function policy_revoke(
  p_target uuid, p_kind text, p_id text, p_effect text, p_actor uuid, p_correlation text default null
) returns uuid language plpgsql as $$
declare v_audit uuid;
begin
  delete from access_grants
    where subject_user_id = p_target and resource_kind = p_kind and resource_id = p_id and effect = p_effect;
  insert into admin_audit_events (event_type, actor, subject_user_id, purpose_code, detail)
    values ('grant_revoked', p_actor, p_target, null,
            jsonb_build_object('resource_kind', p_kind, 'resource_id', p_id, 'effect', p_effect, 'correlation_id', p_correlation))
    returning id into v_audit;
  return v_audit;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. 执行权限：仅 service_role（默认 PUBLIC 有 EXECUTE，必须收回）
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on function policy_approve_registration(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function policy_reject_registration(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function policy_grant(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function policy_revoke(uuid, text, text, text, uuid, text) from public, anon, authenticated;
revoke execute on function audit_events_append_only() from public, anon, authenticated;
