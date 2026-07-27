// RM-3A：组合根（src/index.ts）接线契约 —— 证明"重启硬失败"这条路径被真正拆掉了。
//
// 光有新队列还不够：只要 index.ts 还调 failInterrupted()，重启依旧会把
// queued/running 任务写死成 failed。这里用源码级断言把它钉住，并把
// failInterrupted 从整个 src/ 里清除（端口上留着它就等于留着一把重新走火的枪）。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");
const srcRoot = join(backendRoot, "src");
const index = readFileSync(join(srcRoot, "index.ts"), "utf8");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/**
 * 去掉块注释与行注释，只留可执行代码。
 * 断言的是"**代码**里不再有这个调用"——注释里解释它为什么被删掉是必要的历史记录，
 * 不该因为提到这个词就把测试搞红（那才是为了错误的理由变红/变绿）。
 */
function codeOnly(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, ""))
    .join("\n");
}

describe("RM-3A 组合根接线", () => {
  it("src/ 的**代码**里彻底没有 failInterrupted —— 重启硬失败这条路径不复存在", () => {
    const offenders = walk(srcRoot).filter((f) => codeOnly(f).includes("failInterrupted"));
    expect(offenders.map((f) => f.replace(`${backendRoot}/`, ""))).toEqual([]);
  });

  it("JobStorage 端口上也不再有 failInterrupted（不给它留一把随时能再走火的枪）", () => {
    const port = codeOnly(join(srcRoot, "storage", "port.ts"));
    expect(port).not.toContain("failInterrupted");
  });

  it("旧的进程内 FIFO 队列（src/queue.ts）已被移除，取而代之的是 src/queue/ 端口目录", () => {
    const files = walk(srcRoot).map((f) => f.replace(`${srcRoot}/`, ""));
    expect(files).not.toContain("queue.ts");
    expect(files).toContain("queue/port.ts");
    expect(files).toContain("queue/sqlite-queue.ts");
    expect(files).toContain("queue/worker.ts");
    expect(files).toContain("queue/migrations.ts");
  });

  it("启动时先做队列恢复（recoverExpiredLeases），且发生在 serve() 之前", () => {
    const recover = index.indexOf("recoverExpiredLeases");
    const bind = index.indexOf("serve(");
    expect(recover).toBeGreaterThanOrEqual(0);
    expect(bind).toBeGreaterThan(recover);
  });

  it("优雅停机把 worker 排水接进 shutdown 的 onDraining", () => {
    expect(index).toMatch(/installGracefulShutdown\(/);
    expect(index).toMatch(/drain\(/);
  });

  it("业务代码只依赖 QueueAdapter 端口，不 import SQLite 队列实现", () => {
    for (const f of ["routes.ts", "pipeline/run.ts"]) {
      const src = readFileSync(join(srcRoot, f), "utf8");
      expect(src, `${f} 不得直接依赖 sqlite-queue`).not.toMatch(/sqlite-queue/);
      expect(src, `${f} 不得直接依赖 better-sqlite3`).not.toMatch(/better-sqlite3/);
    }
  });

  it("队列实现只在 src/queue/sqlite-queue.ts 一处触碰 raw 句柄（其余文件面向端口）", () => {
    const queueDir = join(srcRoot, "queue");
    const rawUsers = walk(queueDir).filter((f) => /\braw\b/.test(readFileSync(f, "utf8")));
    expect(rawUsers.map((f) => f.replace(`${srcRoot}/`, ""))).toEqual(["queue/sqlite-queue.ts"]);
  });
});

describe("RM-3A 交付语义必须写在代码里（不得口头承诺 exactly-once）", () => {
  it("端口文档明确 at-least-once + 幂等提交，且不出现 exactly-once 承诺", () => {
    const port = readFileSync(join(srcRoot, "queue", "port.ts"), "utf8");
    expect(port).toMatch(/at-least-once/i);
    expect(port).toMatch(/幂等|idempotent/i);
    // 只允许以"不承诺"的形式提到 exactly-once
    for (const line of port.split("\n")) {
      if (/exactly-once/i.test(line)) {
        expect(line, `exactly-once 只能以否定形式出现：${line}`).toMatch(/不|never|not|NOT|绝不/);
      }
    }
  });
});
