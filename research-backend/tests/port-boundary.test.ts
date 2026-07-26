// RM-2 Task 2 checker P1 修复的守卫（test-first）：业务模块的依赖类型必须是
// JobStorage 端口，而不是具体的 SqliteJobStorage/Db——否则 `.raw` 对业务代码
// 类型可见，所有权边界只靠约定。本文件在修复前无法通过 tsc（createApp/PipelineDeps
// 当时要求具体 Db 类型），修复后由 tsc + vitest 双重把关。
import { describe, expect, it } from "vitest";
import { Db } from "../src/db";
import type { PipelineDeps } from "../src/pipeline/run";
import { createApp } from "../src/routes";
import type { JobStorage } from "../src/storage/port";

// 纯端口视图：编译期抹掉 raw 等实现成员。
const asPort = (s: JobStorage): JobStorage => s;

describe("port boundary: business code depends on JobStorage, not the concrete sqlite class", () => {
  it("Db 实现 JobStorage 端口，health() 报告 sqlite 后端", () => {
    const storage: JobStorage = new Db(":memory:");
    expect(storage.health()).toEqual({ ok: true, backend: "sqlite" });
  });

  it("createApp 接受纯 JobStorage（不要求 raw 句柄）", () => {
    const storage = asPort(new Db(":memory:"));
    const app = createApp({ db: storage, enqueue: () => {}, apiKey: "test-key" });
    expect(app).toBeTruthy();
    // @ts-expect-error JobStorage 端口不得暴露 raw 句柄
    storage.raw;
  });

  it("PipelineDeps.db 是 JobStorage 端口类型", () => {
    const storage = asPort(new Db(":memory:"));
    // 仅类型检查：能把纯端口赋给 PipelineDeps.db 即通过
    const deps: Pick<PipelineDeps, "db"> = { db: storage };
    expect(deps.db).toBe(storage);
  });
});
