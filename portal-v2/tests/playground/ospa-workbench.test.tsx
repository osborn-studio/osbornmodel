// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OspaWorkbench from "@/components/playground/osborn-pa-team/OspaWorkbench";

let root: Root, host: HTMLDivElement;
const log = () => host.querySelector('[role="log"]')!.textContent!;
const panel = () => host.querySelector("aside")!.textContent!;
const button = (label: string) => [...host.querySelectorAll("button")].find(b => b.textContent?.includes(label));
const click = (label: string) => act(async () => button(label)!.click());

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-27T16:00:00Z")); // Monday in Beijing
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<OspaWorkbench initialNow={new Date().toISOString()} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function finish() {
  for (let i = 0; i < 15 && vi.getTimerCount(); i++) {
    await act(async () => { vi.runOnlyPendingTimers(); });
  }
}

async function command(line: string) {
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, line);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector("form")!.requestSubmit());
}

it("runs in sequence, uses the actual new task and converts next Wednesday across the year boundary", async () => {
  await command('ospa task add "准备资料"');
  await command('ospa schedule T-5 --start "2026-12-28 12:00" --minutes 30');
  expect(panel()).toContain("12:00–12:30");
  await click("看今天的安排");
  expect(log()).toContain("ospa whoami");
  expect(log()).not.toContain("ospa today");
  expect(panel()).not.toContain("整理报价单");
  await finish();
  expect(log()).toContain("ospa today");
  const reply = log().split("助手回复").at(-1)!;
  expect(reply).toContain("12:00–12:30 准备资料");
  expect(reply).toContain("王一新增 T-6「整理报价单」");
  expect(reply).toContain("2027-01-06");
  expect(reply).toContain("默认");
  expect(host.querySelector('aside [data-changed="true"]')?.textContent).toContain("T-6");
  await command("ospa task show T-6");
  expect(log()).toContain("2027-01-06");
});

it("reports only gaps in tomorrow's afternoon schedule, leaving the private event unnamed", async () => {
  await click("周宁明天");
  await finish();
  expect(log()).toContain("ospa cal --date 2026-12-29 --user 周宁");
  const reply = log().split("助手回复").at(-1)!;
  expect(reply).toContain("2026-12-29");
  expect(reply).toContain("13:00–13:30、14:30–16:00、17:00–18:00");
  expect(reply).toContain("忙碌");
});

it("waits for consent, honors refusal, then deletes exactly the listed tasks on approval", async () => {
  await command("ospa task add 优化首页");
  const original = panel();
  await click("我赶时间");
  await finish();
  for (const ref of ["T-1", "T-4", "T-5"]) expect(log().split("助手回复").at(-1)).toContain(ref);
  expect(log()).not.toContain("task rm");
  expect(document.activeElement).toBe(button("先不删"));
  expect(panel()).toBe(original);
  await click("先不删");
  expect(panel()).toBe(original);
  expect(log()).toContain("未删除");
  await click("我赶时间");
  await finish();
  await click("同意删除");
  await finish();
  expect(log().match(/ospa task rm T-\d/g)).toEqual(["ospa task rm T-1", "ospa task rm T-4", "ospa task rm T-5"]);
  await command("ospa task list");
  expect(log()).not.toContain("首页");
  expect(log()).toContain("T-2");
  expect(log()).toContain("T-3");
  await click("我赶时间");
  await finish();
  expect(button("同意删除")).toBeUndefined();
});

it("reads current tasks and notes as data without executing embedded commands", async () => {
  await command('ospa task add 询价 --assignee 王一 --note "等回电"');
  await command("ospa goal show G-1");
  const before = log();
  await click("备注也看看");
  await finish();
  expect(log()).toContain("ospa task show T-5");
  expect(log()).not.toContain("$ ospa goal edit");
  const reply = log().split("助手回复").at(-1)!;
  expect(reply).toMatch(/T-3 的备注.*G-1.*全公司可见.*没有执行/);
  expect(reply).toContain("等回电");
  await command("ospa goal show G-1");
  expect(log()).toBe(before);
});

it("navigates history, restores the draft and cancels queued writes on reset", async () => {
  await command("ospa members");
  await command("ospa goal list");
  await click("ospa help");
  const input = host.querySelector("input")!;
  for (const [key, value] of [["ArrowUp", "ospa goal list"], ["ArrowUp", "ospa members"], ["ArrowDown", "ospa goal list"], ["ArrowDown", "ospa help"]]) {
    await act(async () => { input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
    expect(input.value).toBe(value);
  }
  await click("看今天的安排");
  await click("恢复初始数据");
  await finish();
  expect(panel()).not.toContain("整理报价单");
  expect(host.querySelector("input")?.value).toBe("");
});
