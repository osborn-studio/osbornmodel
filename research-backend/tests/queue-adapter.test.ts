// RM-3A（ADR-RM-005 方案 C）：持久化任务队列 —— QueueAdapter 端口契约测试。
//
// 这些用例先于实现写成，用来钉死"重启不再硬失败任务"的新契约：
//   * 入队即持久（enqueue 返回的瞬间，另一个连接就能看见）
//   * lease / leased_until / 心跳续租 / 租约过期回收
//   * 启动恢复 = 过期租约回到可认领，而不是 failInterrupted() 的硬失败
//   * 有界重试 + 指数退避（退避经 next_run_at 表达）
//   * 超过重试上限 → 死信（保留最后一次错误）
//   * 取消：已取消的任务永不再被认领
//   * idempotency_key：同键同载荷 → 返回既有任务；同键不同载荷 → 类型化冲突
//   * 交付语义 at-least-once + 幂等提交：重复提交同一结果安全（不抛、不改变终态）
//
// 明确不承诺 exactly-once：任务体（网络/LLM 调用）可能被合法地执行一次以上。
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "../src/db";
import { IdempotencyConflictError, PayloadConflictError, type QueueAdapter } from "../src/queue/port";
import { createSqliteQueue } from "../src/queue/sqlite-queue";

let tmp: string;
let dbPath: string;
let db: Db;
let clock: number;
let q: QueueAdapter;

const LEASE = 10_000;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "rm3a-queue-"));
  dbPath = join(tmp, "research.db");
  db = new Db(dbPath);
  clock = 1_700_000_000_000;
  q = createSqliteQueue(db, {
    now: () => clock,
    defaultMaxAttempts: 3,
    backoffBaseMs: 1_000,
    backoffMaxMs: 60_000,
  });
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe("RM-3A 持久化入队：enqueue 返回即落盘", () => {
  it("enqueue 返回的瞬间，另一个独立连接就能读到该条目（进程此刻死掉也不丢）", () => {
    q.enqueue({ jobId: "j1", payload: '{"company":"A"}' });
    // 另开一个连接 —— 模拟"进程死了，新进程接手"
    const other = new Db(dbPath);
    const otherQ = createSqliteQueue(other, { now: () => clock });
    const entry = otherQ.get("j1");
    expect(entry).toBeDefined();
    expect(entry?.state).toBe("queued");
    expect(entry?.attempts).toBe(0);
    expect(entry?.payload).toBe('{"company":"A"}');
  });

  it("next_run_at 默认 = 入队时刻；runAt 可把任务推迟到将来（延迟/定时执行）", () => {
    q.enqueue({ jobId: "now", payload: "{}" });
    q.enqueue({ jobId: "later", payload: "{}", runAt: clock + 5_000 });
    expect(q.get("now")?.nextRunAt).toBe(clock);
    expect(q.get("later")?.nextRunAt).toBe(clock + 5_000);

    // 未到期的任务不可被认领
    expect(q.claim("w1", LEASE)?.jobId).toBe("now");
    expect(q.claim("w1", LEASE)).toBeUndefined();
    clock += 5_000;
    expect(q.claim("w1", LEASE)?.jobId).toBe("later");
  });
});

describe("RM-3A 租约与心跳", () => {
  it("claim 授出有界租约，attempts 递增，并返回 fencing token（leaseId）", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("worker-a", LEASE);
    expect(lease).toBeDefined();
    expect(lease?.jobId).toBe("j1");
    expect(lease?.attempt).toBe(1);
    expect(lease?.owner).toBe("worker-a");
    expect(lease?.leasedUntil).toBe(clock + LEASE);
    expect(lease?.leaseId).toMatch(/\S/);
    const e = q.get("j1");
    expect(e?.state).toBe("leased");
    expect(e?.attempts).toBe(1);
  });

  it("被租出的任务在租约有效期内不可被第二个 worker 认领", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    expect(q.claim("w1", LEASE)).toBeDefined();
    clock += LEASE - 1;
    expect(q.claim("w2", LEASE)).toBeUndefined();
  });

  it("心跳续租：持续心跳的 worker 不会丢掉租约", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    clock += LEASE - 1_000;
    expect(q.heartbeat(lease.leaseId, LEASE)).toBe(true);
    expect(q.get("j1")?.leasedUntil).toBe(clock + LEASE);
    // 心跳后跨过原到期点，任务仍属于 w1
    clock += 2_000;
    expect(q.claim("w2", LEASE)).toBeUndefined();
  });

  it("租约过期回收：停止心跳的 worker 失去租约，另一个 worker 拿走它（且 leaseId 换新）", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const dead = q.claim("w1", LEASE)!;
    clock += LEASE + 1;
    const taken = q.claim("w2", LEASE)!;
    expect(taken.jobId).toBe("j1");
    expect(taken.owner).toBe("w2");
    expect(taken.attempt).toBe(2);
    expect(taken.leaseId).not.toBe(dead.leaseId);
    // 旧 worker 若"诈尸"回来提交/续租，一律按过期租约拒绝（fencing token 生效）
    expect(q.heartbeat(dead.leaseId, LEASE)).toBe(false);
    expect(q.complete(dead.leaseId)).toBe("stale-lease");
    expect(q.get("j1")?.state).toBe("leased");
  });

  it("过期租约不会把任务判失败 —— 状态回到可认领（这是替换 failInterrupted 的核心契约）", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    q.claim("w1", LEASE);
    clock += LEASE + 1;
    const recovered = q.recoverExpiredLeases();
    expect(recovered).toBe(1);
    const e = q.get("j1")!;
    expect(e.state).toBe("queued");
    expect(e.leaseId).toBeNull();
    expect(e.owner).toBeNull();
    expect(e.lastError).toBeNull();
    expect(["failed", "dead"]).not.toContain(e.state);
  });

  it("recoverExpiredLeases 只回收过期租约，不动仍在有效期内的租约", () => {
    q.enqueue({ jobId: "stale", payload: "p" });
    q.enqueue({ jobId: "fresh", payload: "p" });
    const stale = q.claim("w1", LEASE)!;   // 先到期
    clock += 1_000;
    const fresh = q.claim("w2", LEASE)!;   // 晚 1s 认领 → 晚 1s 到期
    expect(stale.jobId).toBe("stale");
    expect(fresh.jobId).toBe("fresh");

    clock += LEASE - 500;                  // stale 已过期，fresh 还剩 500ms
    expect(q.recoverExpiredLeases()).toBe(1);
    expect(q.get("stale")?.state).toBe("queued");
    expect(q.get("fresh")?.state).toBe("leased");
    expect(q.get("fresh")?.leaseId).toBe(fresh.leaseId);
  });

  it("releaseOwned：优雅停机时把本实例持有的租约立即交还（不判失败、不等过期）", () => {
    q.enqueue({ jobId: "a", payload: "p" });
    q.enqueue({ jobId: "b", payload: "p" });
    q.claim("me", LEASE);
    q.claim("me", LEASE);
    expect(q.releaseOwned("me")).toBe(2);
    expect(q.get("a")?.state).toBe("queued");
    expect(q.get("b")?.state).toBe("queued");
    // 交还不重置 attempts：投递次数是有界重试的依据（防"每次都杀死进程"的毒药任务无限重投）
    expect(q.get("a")?.attempts).toBe(1);
    // 立即可认领（无需等到租约自然过期）
    expect(q.claim("next", LEASE)).toBeDefined();
  });
});

describe("RM-3A 有界重试 + 指数退避", () => {
  it("失败后重投：退避写进 next_run_at，且按 2 的幂增长", () => {
    q.enqueue({ jobId: "j1", payload: "p", maxAttempts: 5 });
    const l1 = q.claim("w", LEASE)!;
    const r1 = q.fail(l1.leaseId, "boom-1");
    expect(r1).toEqual({ outcome: "retry", attempt: 1, nextRunAt: clock + 1_000 });
    expect(q.get("j1")?.state).toBe("queued");
    expect(q.get("j1")?.lastError).toBe("boom-1");
    // 退避期内不可认领
    expect(q.claim("w", LEASE)).toBeUndefined();

    clock += 1_000;
    const l2 = q.claim("w", LEASE)!;
    expect(l2.attempt).toBe(2);
    const r2 = q.fail(l2.leaseId, "boom-2");
    expect(r2).toEqual({ outcome: "retry", attempt: 2, nextRunAt: clock + 2_000 });

    clock += 2_000;
    const l3 = q.claim("w", LEASE)!;
    const r3 = q.fail(l3.leaseId, "boom-3");
    expect(r3).toEqual({ outcome: "retry", attempt: 3, nextRunAt: clock + 4_000 });
  });

  it("退避有上限（backoffMaxMs），不会无限增长", () => {
    const q2 = createSqliteQueue(db, {
      now: () => clock,
      defaultMaxAttempts: 20,
      backoffBaseMs: 1_000,
      backoffMaxMs: 5_000,
    });
    q2.enqueue({ jobId: "j1", payload: "p" });
    let last = 0;
    for (let i = 0; i < 8; i++) {
      const l = q2.claim("w", LEASE)!;
      const r = q2.fail(l.leaseId, `e${i}`);
      expect(r.outcome).toBe("retry");
      last = (r as { nextRunAt: number }).nextRunAt - clock;
      clock += last;
    }
    expect(last).toBe(5_000);
  });

  it("重试上限：attempts 停在 maxAttempts，不会再被投递", () => {
    q.enqueue({ jobId: "j1", payload: "p", maxAttempts: 3 });
    for (let i = 0; i < 3; i++) {
      const l = q.claim("w", LEASE);
      expect(l, `第 ${i + 1} 次投递应当成功`).toBeDefined();
      q.fail(l!.leaseId, `err-${i + 1}`);
      clock += 60_000;
    }
    expect(q.get("j1")?.attempts).toBe(3);
    // 第 4 次：不再投递
    expect(q.claim("w", LEASE)).toBeUndefined();
    clock += 3_600_000;
    expect(q.claim("w", LEASE)).toBeUndefined();
    expect(q.get("j1")?.attempts).toBe(3);
  });
});

describe("RM-3A 死信", () => {
  it("超过重试上限 → 死信终态，且保留最后一次错误", () => {
    q.enqueue({ jobId: "j1", payload: "p", maxAttempts: 2 });
    const l1 = q.claim("w", LEASE)!;
    expect(q.fail(l1.leaseId, "first failure").outcome).toBe("retry");
    clock += 60_000;
    const l2 = q.claim("w", LEASE)!;
    expect(q.fail(l2.leaseId, "last failure — 保留这条")).toEqual({ outcome: "dead-letter", attempt: 2 });

    const e = q.get("j1")!;
    expect(e.state).toBe("dead");
    expect(e.lastError).toBe("last failure — 保留这条");
    expect(e.leaseId).toBeNull();
    // 死信是终态：永不再被认领，恢复也不会把它拉回来
    clock += 86_400_000;
    expect(q.claim("w", LEASE)).toBeUndefined();
    expect(q.recoverExpiredLeases()).toBe(0);
    expect(q.get("j1")?.state).toBe("dead");
  });

  it("stats 把死信单独计数（运维可见）", () => {
    q.enqueue({ jobId: "j1", payload: "p", maxAttempts: 1 });
    q.enqueue({ jobId: "j2", payload: "p" });
    const l = q.claim("w", LEASE)!;
    q.fail(l.leaseId, "x");
    expect(q.stats().dead).toBe(1);
    expect(q.stats().queued).toBe(1);
  });
});

describe("RM-3A 取消", () => {
  it("排队中的任务可取消，且此后永不被认领", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    expect(q.cancel("j1")).toBe(true);
    expect(q.get("j1")?.state).toBe("cancelled");
    expect(q.claim("w", LEASE)).toBeUndefined();
    clock += 86_400_000;
    expect(q.claim("w", LEASE)).toBeUndefined();
  });

  it("已租出的任务可取消：当前 worker 的租约立刻作废，且不会被重新认领", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const l = q.claim("w1", LEASE)!;
    expect(q.cancel("j1")).toBe(true);
    expect(q.get("j1")?.state).toBe("cancelled");
    // 在途 worker 的提交/失败/心跳全部按过期租约处理
    expect(q.heartbeat(l.leaseId, LEASE)).toBe(false);
    expect(q.complete(l.leaseId)).toBe("stale-lease");
    expect(q.fail(l.leaseId, "late").outcome).toBe("stale-lease");
    // 租约过期后也不会被回收成可认领
    clock += LEASE + 1;
    expect(q.recoverExpiredLeases()).toBe(0);
    expect(q.claim("w2", LEASE)).toBeUndefined();
    expect(q.get("j1")?.state).toBe("cancelled");
  });

  it("取消不存在 / 已终态的任务返回 false（不抛）", () => {
    expect(q.cancel("nope")).toBe(false);
    q.enqueue({ jobId: "j1", payload: "p" });
    const l = q.claim("w", LEASE)!;
    q.complete(l.leaseId);
    expect(q.cancel("j1")).toBe(false);
    expect(q.get("j1")?.state).toBe("done");
  });
});

describe("RM-3A idempotency_key", () => {
  it("同键 + 同载荷 → 返回既有任务，不新建（重复提交无害）", () => {
    const a = q.enqueue({ jobId: "j1", payload: '{"company":"A"}', idempotencyKey: "k1" });
    expect(a).toEqual({ jobId: "j1", deduplicated: false });
    const b = q.enqueue({ jobId: "j2-would-be-new", payload: '{"company":"A"}', idempotencyKey: "k1" });
    expect(b).toEqual({ jobId: "j1", deduplicated: true });
    expect(q.get("j2-would-be-new")).toBeUndefined();
    expect(q.stats().queued).toBe(1);
  });

  it("同键 + 不同载荷 → 类型化冲突（IdempotencyConflictError），不静默改写也不静默复用", () => {
    q.enqueue({ jobId: "j1", payload: '{"company":"A"}', idempotencyKey: "k1" });
    let err: unknown;
    try {
      q.enqueue({ jobId: "j2", payload: '{"company":"B"}', idempotencyKey: "k1" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(IdempotencyConflictError);
    expect((err as IdempotencyConflictError).code).toBe("IDEMPOTENCY_CONFLICT");
    expect((err as IdempotencyConflictError).idempotencyKey).toBe("k1");
    expect((err as IdempotencyConflictError).existingJobId).toBe("j1");
    expect(q.get("j2")).toBeUndefined();
    expect(q.get("j1")?.payload).toBe('{"company":"A"}');
  });

  it("去重在终态之后依然成立（保留窗口 = 队列条目的存续期）", () => {
    q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k1" });
    const l = q.claim("w", LEASE)!;
    q.complete(l.leaseId);
    clock += 86_400_000 * 30;
    expect(q.enqueue({ jobId: "j2", payload: "p", idempotencyKey: "k1" })).toEqual({
      jobId: "j1",
      deduplicated: true,
    });
  });

  it("purgeTerminal 显式释放保留窗口：清掉终态条目后同一个键可再次使用", () => {
    q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k1" });
    const l = q.claim("w", LEASE)!;
    q.complete(l.leaseId);
    clock += 86_400_000;
    expect(q.purgeTerminal(clock - 3_600_000)).toBe(1);
    expect(q.get("j1")).toBeUndefined();
    expect(q.enqueue({ jobId: "j2", payload: "p", idempotencyKey: "k1" })).toEqual({
      jobId: "j2",
      deduplicated: false,
    });
  });

  it("purgeTerminal 绝不清理未终结（queued/leased）的条目", () => {
    q.enqueue({ jobId: "queued", payload: "p" });
    q.enqueue({ jobId: "leased", payload: "p" });
    q.claim("w", LEASE);
    clock += 86_400_000;
    expect(q.purgeTerminal(clock)).toBe(0);
    expect(q.get("queued")).toBeDefined();
    expect(q.get("leased")).toBeDefined();
  });

  it("无 idempotencyKey 的任务互不去重", () => {
    q.enqueue({ jobId: "a", payload: "same" });
    q.enqueue({ jobId: "b", payload: "same" });
    expect(q.stats().queued).toBe(2);
  });

  it("同一个 jobId 重复入队是幂等的（不新建第二条、不报错）", () => {
    expect(q.enqueue({ jobId: "j1", payload: "p" })).toEqual({ jobId: "j1", deduplicated: false });
    expect(q.enqueue({ jobId: "j1", payload: "p" })).toEqual({ jobId: "j1", deduplicated: true });
    expect(q.stats().queued).toBe(1);
  });
});

describe("RM-3A 幂等提交（at-least-once 的必要配套）", () => {
  it("同一个租约重复 complete：第二次报 already-committed，终态不变、不抛", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const l = q.claim("w", LEASE)!;
    expect(q.complete(l.leaseId)).toBe("committed");
    const after = q.get("j1")!;
    expect(after.state).toBe("done");
    expect(q.complete(l.leaseId)).toBe("already-committed");
    expect(q.complete(l.leaseId)).toBe("already-committed");
    const again = q.get("j1")!;
    expect(again.state).toBe("done");
    expect(again.attempts).toBe(after.attempts);
    expect(again.updatedAt).toBe(after.updatedAt); // 重复提交不产生新的写
  });

  it("已完成的任务永不再被认领 / 被恢复", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const l = q.claim("w", LEASE)!;
    q.complete(l.leaseId);
    clock += 86_400_000;
    expect(q.claim("w2", LEASE)).toBeUndefined();
    expect(q.recoverExpiredLeases()).toBe(0);
  });

  it("对未知/伪造的 leaseId：complete/fail/heartbeat 一律 stale，不抛、不改动任何行", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    expect(q.complete("forged")).toBe("stale-lease");
    expect(q.fail("forged", "x").outcome).toBe("stale-lease");
    expect(q.heartbeat("forged", LEASE)).toBe(false);
    expect(q.get("j1")?.state).toBe("queued");
    expect(q.get("j1")?.attempts).toBe(0);
  });
});

describe("RM-3A 认领顺序", () => {
  it("到期任务按 next_run_at 先到先得（FIFO 语义在同一时刻退化为入队顺序）", () => {
    q.enqueue({ jobId: "a", payload: "p" });
    q.enqueue({ jobId: "b", payload: "p" });
    q.enqueue({ jobId: "c", payload: "p" });
    expect(q.claim("w", LEASE)?.jobId).toBe("a");
    expect(q.claim("w", LEASE)?.jobId).toBe("b");
    expect(q.claim("w", LEASE)?.jobId).toBe("c");
  });
});

// ── codex review round 1 修复的用例（全部 test-first）─────────────────────────

describe("RM-3A P1：租约续期必须单调，墙钟往回跳不得缩短一个健康的租约", () => {
  it("heartbeat 取 MAX(现有到期, now+extend)：时钟回拨后租约不缩短，活着的 worker 不丢租约", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    const until0 = q.get("j1")!.leasedUntil!;
    expect(until0).toBe(clock + LEASE);

    // NTP 把数据库时钟往回拨 8s；worker 完全健康，照常心跳
    clock -= 8_000;
    expect(q.heartbeat(lease.leaseId, LEASE)).toBe(true);
    expect(q.get("j1")!.leasedUntil!).toBe(until0);   // 只增不减

    // 时钟拨回来之后，租约仍然有效，任务没有被别人抢走
    clock += 8_000;
    expect(q.claim("w2", LEASE)).toBeUndefined();
    expect(q.get("j1")?.owner).toBe("w1");
  });

  it("向前正常推进时心跳照常延长租约（单调化不能把续租功能改没了）", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    clock += 1_000;
    q.heartbeat(lease.leaseId, LEASE);
    expect(q.get("j1")!.leasedUntil!).toBe(clock + LEASE);
  });
});

describe("RM-3A P1：jobId 已存在时，幂等契约不得被绕过", () => {
  it("同 jobId + 不同载荷 → PayloadConflictError（绝不静默复用、也绝不静默改写）", () => {
    q.enqueue({ jobId: "j1", payload: '{"company":"A"}' });
    expect(() => q.enqueue({ jobId: "j1", payload: '{"company":"B"}' })).toThrowError(PayloadConflictError);
    expect(q.get("j1")?.payload).toBe('{"company":"A"}');
  });

  it("同 jobId + 一个尚未绑定到它的幂等键 → IdempotencyConflictError（键不会被事后偷偷绑上）", () => {
    q.enqueue({ jobId: "j1", payload: "p" });                       // 无键入队
    let err: unknown;
    try {
      q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k-new" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(IdempotencyConflictError);
    expect(q.get("j1")?.idempotencyKey).toBeNull();
    // 而且 k-new 没有被消耗：它仍然可以绑定到一个新任务
    expect(q.enqueue({ jobId: "j2", payload: "p2", idempotencyKey: "k-new" })).toEqual({
      jobId: "j2", deduplicated: false,
    });
  });

  it("同 jobId + 与既有条目不同的幂等键 → 冲突（不能拿另一个键去指同一个任务）", () => {
    q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k1" });
    expect(() => q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k2" }))
      .toThrowError(IdempotencyConflictError);
    expect(q.get("j1")?.idempotencyKey).toBe("k1");
  });

  it("同 jobId + 同键 + 同载荷 → 依旧是干净的幂等重放", () => {
    q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k1" });
    expect(q.enqueue({ jobId: "j1", payload: "p", idempotencyKey: "k1" })).toEqual({
      jobId: "j1", deduplicated: true,
    });
  });
});

describe("RM-3A P1（round 2）：时钟向前跳不得把租约拉到天边", () => {
  it("心跳把租约夹在 now + maxLeaseMs 之内，之后时钟回正也能正常回收", () => {
    const q2 = createSqliteQueue(db, { now: () => clock, maxLeaseMs: 30_000 });
    q2.enqueue({ jobId: "j1", payload: "p" });
    const lease = q2.claim("w1", LEASE)!;

    // 时钟向前暴跳一年，worker 照常心跳 → leased_until 若无上限会被推到一年后
    clock += 365 * 86_400_000;
    q2.heartbeat(lease.leaseId, LEASE);
    expect(q2.get("j1")!.leasedUntil!).toBeLessThanOrEqual(clock + 30_000);

    // 时钟回正之后 worker 死了：租约必须还能在有限时间内被回收
    clock -= 365 * 86_400_000;
    clock += 30_001;
    expect(q2.recoverExpiredLeases()).toBe(1);
    expect(q2.get("j1")?.state).toBe("queued");
  });

  it("leased_until 落在 now + maxLeaseMs 之外（不可能的未来）时按损坏处理，直接回收", () => {
    const q2 = createSqliteQueue(db, { now: () => clock, maxLeaseMs: 30_000 });
    q2.enqueue({ jobId: "j1", payload: "p" });
    q2.claim("w1", LEASE);
    // 直接把一个"天边"的到期时间写进去，模拟时钟异常期间落下的损坏值
    db.raw.prepare("UPDATE job_queue SET leased_until = ? WHERE job_id = 'j1'").run(clock + 10 * 365 * 86_400_000);
    expect(q2.recoverExpiredLeases()).toBe(1);
    expect(q2.get("j1")?.state).toBe("queued");
  });

  it("正常情况下 maxLeaseMs 不改变任何行为（上限不能把续租功能改坏）", () => {
    const q2 = createSqliteQueue(db, { now: () => clock, maxLeaseMs: 900_000 });
    q2.enqueue({ jobId: "j1", payload: "p" });
    const l = q2.claim("w1", LEASE)!;
    clock += 1_000;
    q2.heartbeat(l.leaseId, LEASE);
    expect(q2.get("j1")!.leasedUntil).toBe(clock + LEASE);
  });

  it("holdsLease：只有当前租约持有者为 true", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const a = q.claim("w1", 1)!;
    clock += 2;
    const b = q.claim("w2", LEASE)!;
    expect(q.holdsLease(b.leaseId)).toBe(true);
    expect(q.holdsLease(a.leaseId)).toBe(false);
    expect(q.holdsLease("forged")).toBe(false);
    q.cancel("j1");
    expect(q.holdsLease(b.leaseId)).toBe(false);
  });
});

// ── codex review round 3 的 P1：租约有效性判据必须**四处一致** ─────────────────
// 之前 holdsLease 检查了到期时间，heartbeat / complete / fail 却只看
// lease_id + state='leased'。于是存在一个"已过期但还没被接管"的窗口：
// 在这个窗口里，fencing 已经正确地拦住了业务写，同一个僵尸 worker 却还能
// 续租（把租约救活并重置自我失租的计时）、还能提交或判失败整条队列条目。
describe("RM-3A P1（round 3）：已过期但尚未被接管的租约，一律不再被承认", () => {
  const expire = () => { clock += LEASE + 1; };

  it("heartbeat 不能复活一个已经过期的租约", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    const until0 = q.get("j1")!.leasedUntil!;
    expire();                                        // 过期，但还没有人来接管

    expect(q.heartbeat(lease.leaseId, LEASE)).toBe(false);
    expect(q.get("j1")!.leasedUntil).toBe(until0);   // 一个字节都没被改
    // 依旧可被回收/接管（过期就是过期）
    expect(q.recoverExpiredLeases()).toBe(1);
  });

  it("complete 不能提交一个已经过期的租约（哪怕还没被别人抢走）", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    expire();

    expect(q.complete(lease.leaseId)).toBe("stale-lease");
    expect(q.get("j1")?.state).toBe("leased");       // 没被改成 done
    // 任务因此还能被重新投递（at-least-once 的正确结局）
    expect(q.claim("w2", LEASE)?.jobId).toBe("j1");
  });

  it("fail 不能判决一个已经过期的租约", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    expire();

    expect(q.fail(lease.leaseId, "late failure").outcome).toBe("stale-lease");
    expect(q.get("j1")?.lastError).toBeNull();
    expect(q.get("j1")?.attempts).toBe(1);           // 没被额外记一次失败
  });

  it("holdsLease 与 heartbeat/complete/fail 对同一条租约给出一致的判断", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;

    // 有效期内：四者全部承认
    expect(q.holdsLease(lease.leaseId)).toBe(true);
    expect(q.heartbeat(lease.leaseId, LEASE)).toBe(true);

    expire();
    // 过期后：四者全部拒绝
    expect(q.holdsLease(lease.leaseId)).toBe(false);
    expect(q.heartbeat(lease.leaseId, LEASE)).toBe(false);
    expect(q.fail(lease.leaseId, "x").outcome).toBe("stale-lease");
    expect(q.complete(lease.leaseId)).toBe("stale-lease");
  });

  it("到期时间落在「不可能的未来」时同样四处一致地被拒绝", () => {
    const q2 = createSqliteQueue(db, { now: () => clock, maxLeaseMs: 30_000 });
    q2.enqueue({ jobId: "j1", payload: "p" });
    const lease = q2.claim("w1", LEASE)!;
    db.raw.prepare("UPDATE job_queue SET leased_until = ? WHERE job_id = 'j1'").run(clock + 10 * 86_400_000);

    expect(q2.holdsLease(lease.leaseId)).toBe(false);
    expect(q2.heartbeat(lease.leaseId, LEASE)).toBe(false);
    expect(q2.complete(lease.leaseId)).toBe("stale-lease");
    expect(q2.fail(lease.leaseId, "x").outcome).toBe("stale-lease");
  });

  it("已提交（done）的条目重复 complete 仍然是 already-committed，不受到期判据影响", () => {
    q.enqueue({ jobId: "j1", payload: "p" });
    const lease = q.claim("w1", LEASE)!;
    expect(q.complete(lease.leaseId)).toBe("committed");
    clock += 86_400_000;                             // 早就"过期"了
    expect(q.complete(lease.leaseId)).toBe("already-committed");
    expect(q.get("j1")?.state).toBe("done");
  });
});

// ── codex review round 4 的 P1：租约时长与租约上限不得互相打架 ─────────────────
// 如果 leaseMs > maxLeaseMs，claim 授出的租约会**当场**落在"不可能的未来"之外，
// 于是 isLeaseValid 立刻判它无效：fenced 写全挂、心跳/提交/失败全 stale、
// 队列反复回收同一条任务 —— 整个队列彻底停摆。适配器必须自己夹住，
// 不能指望调用方永远配对。
describe("RM-3A P1（round 4）：leaseMs 超过 maxLeaseMs 时不得造出一条生来就无效的租约", () => {
  it("claim 把租约夹进上限之内，授出的租约立刻就是有效的", () => {
    const q2 = createSqliteQueue(db, { now: () => clock, maxLeaseMs: 5_000 });
    q2.enqueue({ jobId: "j1", payload: "p" });
    const lease = q2.claim("w1", 3_600_000)!;          // 请求 1 小时，上限只有 5 秒

    expect(lease.leasedUntil).toBe(clock + 5_000);
    expect(q2.holdsLease(lease.leaseId), "刚授出的租约必须是有效的").toBe(true);
    expect(q2.heartbeat(lease.leaseId, 3_600_000)).toBe(true);
    expect(q2.get("j1")!.leasedUntil!).toBeLessThanOrEqual(clock + 5_000);
    expect(q2.complete(lease.leaseId)).toBe("committed");   // 任务真的能被完成
  });

  it("整条流水线在这种配置下依然能推进（不会陷入「认领→立刻失效→再认领」的死循环）", () => {
    const q2 = createSqliteQueue(db, { now: () => clock, maxLeaseMs: 2_000, defaultMaxAttempts: 3 });
    q2.enqueue({ jobId: "j1", payload: "p" });
    const lease = q2.claim("w1", 999_999_999)!;
    expect(q2.holdsLease(lease.leaseId)).toBe(true);
    expect(q2.fail(lease.leaseId, "boom").outcome).toBe("retry");   // 判决被接受
    expect(q2.get("j1")?.attempts).toBe(1);
  });
});
