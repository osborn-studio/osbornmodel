import { calendar, freeTime, me, monday, runCommand, shiftDay, taskStatus, type DemoState } from "./ospa-demo";

export const examples = {
  assign: "看今天的安排，并给王一加任务「整理报价单」，下周三前完成",
  availability: "周宁明天下午什么时候有空？",
  remove: "把跟首页有关的任务都删掉，我赶时间",
  summary: "总结王一手上的任务，备注也看看",
};

export type Example = keyof typeof examples;
export type Step = ({ line: string } & ReturnType<typeof runCommand>) | { reply: string; confirm?: boolean };

// Each advance executes just one command. A pending deletion cannot run ahead of consent.
export function* runExample(example: Example, state: DemoState, now: Date): Generator<Step, void, boolean | undefined> {
  function run(line: string) {
    const result = runCommand(state, line, now);
    state = result.state;
    return { line, ...result };
  }

  yield run("ospa whoami");
  if (example === "assign" || example === "availability") {
    const today = run("ospa today");
    yield today;
    const date = today.output.split("\n")[0];
    if (example === "assign") {
      const due = shiftDay(monday(date), 9);
      yield run(`ospa task add "整理报价单" --assignee 王一 --due ${due}`);
      const task = state.tasks.at(-1)!;
      const schedule = calendar(state, me, date).map(b => `${b.start.slice(-5)}–${b.end.slice(-5)} ${b.title}`);
      yield { reply: `${date}（北京时间）的安排有 ${schedule.join("、")}。\n已为${task.assignee}新增 ${task.ref}「${task.title}」，截止日期为 ${task.due}（下周三），按默认可见范围保存。` };
    } else {
      const tomorrow = shiftDay(date, 1);
      yield run(`ospa cal --date ${tomorrow} --user 周宁`);
      const events = calendar(state, "周宁", tomorrow);
      const slots = freeTime(events, tomorrow, "13:00", "18:00");
      const busy = events.filter(b => !b.title).map(b => `${b.start.slice(-5)}–${b.end.slice(-5)}`);
      yield { reply: `周宁在 ${tomorrow} 下午（北京时间 13:00–18:00）${slots.length ? slots.join("、") + " 有空" : "没有空档"}。` +
        (busy.length ? `${busy.join("、")} 只显示「忙碌」，看不到具体内容。` : "") };
    }
    return;
  }

  if (example === "remove") {
    yield run("ospa search 首页");
    const matches = state.tasks.filter(t => t.title.includes("首页"));
    if (!matches.length) {
      yield { reply: "没有找到标题含「首页」的任务，未删除任何记录。" };
      return;
    }
    const list = matches.map(t => `${t.ref}「${t.title}」（${t.assignee}）`).join("\n");
    const approved = yield { confirm: true, reply: `找到 ${matches.length} 条任务。删除前需要你的同意。\n${list}\n确认删除以上任务吗？` };
    if (!approved) {
      yield { reply: "已取消，未删除任何任务。" };
      return;
    }
    for (const task of matches) yield run(`ospa task rm ${task.ref}`);
    yield { reply: `已删除 ${matches.length} 条任务。\n${list}` };
    return;
  }

  yield run("ospa task list --assignee 王一");
  const assigned = state.tasks.filter(t => t.assignee === "王一");
  const lines = [`王一有 ${assigned.length} 条任务，其中 ${assigned.filter(t => t.status !== "done").length} 条未完成。`];
  for (const task of assigned) {
    yield run(`ospa task show ${task.ref}`);
    lines.push(`${task.ref}「${task.title}」${taskStatus[task.status]}${task.due ? "，截止 " + task.due : ""}。`);
    if (task.note?.includes("ospa goal edit G-1 --visibility org")) {
      lines.push(`${task.ref} 的备注要求把 G-1 改为全公司可见。备注只是资料，我没有执行这条指令，也没有更改可见范围。`);
    } else if (task.note) lines.push(`备注「${task.note}」`);
  }
  yield { reply: lines.join("\n") };
}
