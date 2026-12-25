import { describe, expect, it } from "vitest";
import { createDemoState, runCommand } from "@/lib/playground/ospa-demo";

const newYear = new Date("2026-12-31T16:01:00Z");

function session(now = newYear) {
  let state = createDemoState(now);
  return (line: string) => {
    const before = structuredClone(state);
    const result = runCommand(state, `ospa ${line}`, now);
    expect(state).toEqual(before);
    expect(result.exitCode, result.output).toBe(0);
    state = result.state;
    return result.output;
  };
}

describe("ospa demo", () => {
  it("identifies the signed-in member and lists the fictional team", () => {
    const run = session();
    expect(run("whoami")).toMatch(/林晓.*成员/);
    const members = run("members");
    expect(members).toMatch(/周宁\s+负责人/);
    for (const name of ["林晓", "王一", "赵乐"]) expect(members).toContain(name);
    expect(run("help")).toContain("task");
    expect(run("--help")).toEqual(run("help"));
    expect(run("project list")).toContain("P-1");
    expect(run("team")).toContain("计划分钟");
    const weekly = run("team 王一 --week");
    expect(weekly).toMatch(/2026-12-28 至 2027-01-03[\s\S]*王一/);
    expect(weekly).not.toContain("林晓");
  });

  it("aligns the assignee column for half-width and full-width titles", () => {
    const run = session();
    run("task add ABC --assignee 赵乐");
    run("task add 中文标题 --assignee 赵乐");
    const lines = run("task list").split("\n");
    const columns = ["ABC", "中文标题"].map((title) => {
      const line = lines.find((row) => row.includes(title))!;
      return line.split("赵乐")[0].replace(/\p{Script=Han}/gu, "xx").length;
    });
    expect(columns[1]).toBe(columns[0]);
  });

  it.each([
    ["2026-12-27T15:59:00Z", "2026-12-27"],
    ["2026-12-27T16:00:00Z", "2026-12-28"],
    ["2026-12-31T16:00:00Z", "2027-01-01"],
  ])("uses Beijing's date at %s", (instant, date) => {
    const run = session(new Date(instant));
    expect(run("today").split("\n")[0]).toBe(date);
    expect(run("cal")).toContain(date);
  });

  it("schedules both types of record, filters Monday to Sunday, and masks private blocks", () => {
    const run = session();
    run('schedule G-1 --start "2026-12-27 14:00" --minutes 60');
    run('schedule G-1 --start "2026-12-28 14:00" --minutes 60');
    run('schedule T-1 --start "2027-01-03 14:00" --minutes 45');
    run('schedule T-1 --start "2027-01-04 14:00" --minutes 45');
    const week = run("cal --week");
    expect(week).toContain("2026-12-28 15:00");
    expect(week).toContain("2027-01-03 14:45");
    expect(week).not.toMatch(/2026-12-27|2027-01-04/);
    expect(run("cal --date 2027-01-03")).toContain("2027-01-03 14:00");
    expect(run("cal --date 2027-01-02 --user 周宁")).toMatch(/周宁\s+忙碌/);
  });

  it("carries a block across midnight and removes the occupied time from today's free slots", () => {
    const run = session();
    const output = run('schedule G-1 --start "2026-12-31 23:45" --minutes 600');
    expect(output).toContain("2027-01-01 09:45");
    expect(run("cal")).toContain("2026-12-31 23:45");
    expect(run("today").split("空闲时间")[1]).not.toContain("09:00");
    expect(run("team 林晓")).toMatch(/\s720\s+0$/);
  });

  it("treats quoted options and escaped quotes as data", () => {
    const run = session();
    const added = run(String.raw`task add "--week" --note "--due \"今晚\""`);
    expect(run(`task show ${added.match(/T-\d+/)![0]}`)).toContain('--due "今晚"');
  });

  it("preserves quoted arguments, links the goal and persists status changes and deletion", () => {
    const run = session();
    const row = run('task add "整理 A 组报价" --assignee 王一 --due 2027-01-06 --goal G-1 --visibility project --note "确认 A 组"');
    const ref = row.match(/T-\d+/)![0];
    expect(run("task list --assignee 王一")).toContain("整理 A 组报价");
    expect(run("task list --assignee 林晓")).not.toContain(ref);
    expect(run('search "A 组"')).toContain(ref);
    const detail = run(`task show ${ref}`);
    for (const text of ["项目可见", "确认 A 组", "G-1", "2027-01-06"]) expect(detail).toContain(text);
    for (const [action, status] of [["start", "进行中"], ["done", "已完成"], ["reopen", "待办"]]) {
      run(`task ${action} ${ref}`);
      expect(run(`task show ${ref}`)).toContain(status);
    }
    run(`task rm ${ref}`);
    expect(run("task list")).not.toContain(ref);
  });

  it("persists the goal period, deadline, visibility and completion", () => {
    const run = session();
    const row = run('goal add "完成预算" --bucket this_month --due 2027-01-31');
    const ref = row.match(/G-\d+/)![0];
    expect(run("goal list")).toMatch(/完成预算.*本月.*2027-01-31/);
    run(`goal edit ${ref} --visibility private`);
    expect(run(`goal show ${ref}`)).toContain("私人");
    run(`goal edit ${ref} --visibility org`);
    run(`goal done ${ref}`);
    const detail = run(`goal show ${ref}`);
    expect(detail).toContain("全公司");
    expect(detail).toContain("已完成");
  });

  it("updates a key result in the current quarter", () => {
    const run = session();
    expect(run('kr update K-1 --value 35 --confidence at_risk --note "延期 一周"')).toContain("延期 一周");
    const okr = run("okr");
    expect(okr).toMatch(/O-1.*2027 Q1/);
    expect(okr).toMatch(/K-1.*35.*有风险/);
    expect(okr).toContain("K-2");
    run("kr update K-1 --confidence on_track");
    expect(run("okr")).toMatch(/K-1.*35.*正常/);
  });

  it.each([
    "", "today", "ospa unknown", "ospa task add", 'ospa task add "未闭合', "ospa task add 测试 --due",
    "ospa task rm T-1 T-2", "ospa task add 测试 --assignee 林晓 --assignee 王一",
    "ospa task add 测试 --due 2027-02-29", "ospa task add 测试 --assignee 张三",
    "ospa task add 测试 --goal G-999", "ospa task rm T-999", "ospa task done T-1 --force",
    "ospa goal edit G-1 --visibility public", "ospa goal done G-999", "ospa goal add 测试 --bucket invalid",
    "ospa cal --week --date 2027-01-01", "ospa cal --date 2027-04-31", "ospa cal --user 张三",
    'ospa schedule T-1 --start "2027-01-01 24:01" --minutes 30',
    'ospa schedule G-1 --start "2027-01-01 10:00" --minutes 0',
    "ospa kr update K-1 --value NaN", "ospa kr update K-999 --value 1",
  ])("rejects %s in Chinese without changing data", (line) => {
    const state = createDemoState(newYear);
    const before = structuredClone(state);
    const result = runCommand(state, line, newYear);
    expect(result.exitCode).toBe(2);
    expect(result.output).toMatch(/\p{Script=Han}/u);
    expect(result.state).toEqual(before);
    expect(state).toEqual(before);
  });
});
