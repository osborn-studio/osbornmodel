"use client";

import { useEffect, useRef, useState } from "react";
import { beijingDate, calendar, createDemoState, me, runCommand, taskStatus, type DemoState } from "@/lib/playground/ospa-demo";
import { examples, runExample, type Example, type Step } from "@/lib/playground/ospa-examples";

function CommandBox({ disabled, onRun }: { disabled: boolean; onRun: (line: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [offset, setOffset] = useState(0);
  const line = offset ? history[history.length - offset] : draft;
  function edit(value: string) {
    setDraft(value);
    setOffset(0);
  }
  return (
    <form onSubmit={e => {
      e.preventDefault();
      if (disabled || !line.trim()) return;
      onRun(line.trim());
      setHistory([...history, line.trim()]);
      edit("");
      input.current?.focus();
    }}>
      <fieldset disabled={disabled}>
        <div className="ospa-bar">
          <label htmlFor="ospa-line">自己试一条命令</label>
          <small>↑ ↓ 历史记录</small>
        </div>
        <div className="mt-3 flex gap-2">
          <input className="num" ref={input} id="ospa-line" placeholder="ospa help" value={line}
            autoComplete="off" autoCapitalize="off" spellCheck={false}
            onChange={e => edit(e.target.value)}
            onKeyDown={e => {
              if (e.nativeEvent.isComposing || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              setOffset(Math.min(history.length, Math.max(0, offset + (e.key === "ArrowUp" ? 1 : -1))));
            }} />
          <button className="ospa-run" disabled={!line.trim()}>运行</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {["ospa today", "ospa task list", "ospa okr", "ospa help"].map(cmd =>
            <button key={cmd} className="ospa-chip num" type="button" onClick={() => {
              edit(cmd);
              input.current?.focus();
            }}>{cmd}</button>)}
        </div>
      </fieldset>
    </form>
  );
}

function CurrentData({ state, before, date, reset }: {
  state: DemoState; before: DemoState; date: string; reset: () => void;
}) {
  const events = calendar(state, me, date);
  const removed = before.tasks.filter(t => !state.tasks.some(next => next.ref === t.ref));
  const otherChanges = [
    ...state.goals.filter(g => !before.goals.includes(g)),
    ...state.keys.filter(k => !before.keys.includes(k)),
    ...state.blocks.filter(b => !before.blocks.includes(b) && !events.some(event => event.id === b.id)),
  ];
  return (
    <aside className="ospa-panel ospa-data" aria-label="当前数据">
      <div className="ospa-bar">
        <h2>当前数据</h2>
        <button className="ospa-link" onClick={reset}>恢复初始数据</button>
      </div>
      {removed.map(t => <p key={t.ref} className="ospa-change">已删除 {t.ref} · {t.title}</p>)}
      {otherChanges.map(i => <p key={i.ref} className="ospa-change">已更新 {i.ref} · {i.title}</p>)}
      <div className="ospa-bar">
        <h3>我的今日日程 · {me}</h3>
        <small>{date} 北京时间</small>
      </div>
      <ul className="ospa-agenda">
        {events.map(b =>
          <li key={b.id} data-changed={!before.blocks.includes(b)}>
            <span className="num">{b.start.slice(-5)}–{b.end.slice(-5)}</span>
            {b.title}
          </li>)}
      </ul>
      {!events.length && <p>今天暂无日程</p>}
      <div className="ospa-bar">
        <h3>团队任务</h3>
        <small>{state.tasks.filter(t => t.status !== "done").length} 条未完成</small>
      </div>
      <ul className="ospa-tasks">
        {state.tasks.map(t =>
          <li key={t.ref} data-changed={!before.tasks.includes(t)}>
            <span className="num">{t.ref}</span>
            <div>{t.title}<small>{t.assignee} · {t.due ? `${t.due} 截止` : "未设截止日期"}</small></div>
            <span data-status={t.status}>{taskStatus[t.status]}</span>
          </li>)}
      </ul>
      {!state.tasks.length && <p>暂无任务</p>}
    </aside>
  );
}

const install = "npx skills add osborn-studio/osborn-pa-team-skill";

function Installation() {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(install);
      setStatus("已复制");
    } catch {
      setStatus("复制失败，请选中命令手动复制。");
    }
  }
  return (
    <section className="ospa-install">
      <div className="ospa-bar">
        <h2>装到自己的 AI 工具</h2>
        <a className="ospa-link" href="https://github.com/osborn-studio/osborn-pa-team-skill" target="_blank" rel="noreferrer">在 GitHub 查看 Skill ↗</a>
      </div>
      <p>支持 Claude Code、Codex、Kimi Code、ZCode、WorkBuddy 等工具。使用真实数据需要公司的 Osborn PA 团队版服务器账号。</p>
      <div className="ospa-bar ospa-install-line">
        <code className="num select-all">{install}</code>
        <button className="ospa-link" onClick={copy}>复制命令</button>
      </div>
      <small role="status">{status}</small>
    </section>
  );
}

function initialSession(now: Date) {
  const state = createDemoState(now);
  const line = "ospa whoami";
  const steps: Step[] = [{ line, ...runCommand(state, line, now) }];
  return { state, before: state, date: beijingDate(now), steps, example: null as Example | null };
}

export default function OspaWorkbench({ initialNow }: { initialNow: string }) {
  const [session, setSession] = useState(() => initialSession(new Date(initialNow)));
  const [resetCount, setResetCount] = useState(0);
  const flow = useRef<ReturnType<typeof runExample> | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const decline = useRef<HTMLButtonElement>(null);
  const { state, steps, example } = session;
  const last = steps.at(-1);
  const waiting = last && "reply" in last && last.confirm;
  const running = example && last && "line" in last && !last.exitCode;
  const busy = Boolean(waiting || running);

  function advance(approved?: boolean) {
    const next = flow.current?.next(approved);
    if (!next || next.done) return;
    const step = next.value;
    setSession(prev => ({ ...prev, steps: [...prev.steps, step], state: "line" in step ? step.state : prev.state }));
  }

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    if (waiting) decline.current?.focus();
    if (running) {
      const timer = window.setTimeout(advance, 800);
      return () => window.clearTimeout(timer);
    }
  }, [steps, running, waiting]);

  function start(id: Example) {
    if (busy) return;
    const now = new Date();
    flow.current = runExample(id, state, now);
    setSession({ state, before: state, date: beijingDate(now), steps: [], example: id });
    advance();
    log.current?.scrollIntoView?.({ block: "nearest" });
  }

  function command(line: string) {
    const now = new Date();
    const result = runCommand(state, line, now);
    setSession({ state: result.state, before: state, date: beijingDate(now), example: null, steps: [{ line, ...result }] });
  }

  function reset() {
    flow.current = null;
    setSession(initialSession(new Date()));
    setResetCount(n => n + 1);
  }

  return (
    <>
      <div className="ospa-layout">
        <div className="min-w-0">
          <div className="ospa-bar">
            <h2>示例请求</h2>
            <small>{waiting ? "等待确认" : running ? "正在逐步执行…" : "选择一条直接运行"}</small>
          </div>
          <div className="ospa-examples">
            {(Object.keys(examples) as Example[]).map((id, index) =>
              <button key={id} aria-pressed={id === example} aria-disabled={busy} onClick={() => start(id)}>
                <span aria-hidden="true" className="num">0{index + 1}</span>
                {examples[id]}
              </button>)}
          </div>
          <section className="ospa-panel">
            <div className="ospa-bar">
              <h2>执行过程</h2>
              <small>{example ? `已运行 ${steps.filter(s => "line" in s).length} 条命令` : "本地命令行"}</small>
            </div>
            <div ref={log} className="ospa-log thin-scroll" role="log" aria-live="polite" aria-label="执行过程" tabIndex={0}>
              {steps.map((step, index) => "line" in step ?
                <div key={index}>
                  <code className="num">$ {step.line}</code>
                  <pre className="num thin-scroll" tabIndex={0}>{step.output}</pre>
                  {step.exitCode !== 0 && <span className="neg">退出码 {step.exitCode}</span>}
                </div> :
                <div className="ospa-reply" key={index}>
                  <strong>助手回复</strong>
                  <p>{step.reply}</p>
                </div>
              )}
              {waiting && <div className="flex gap-3">
                <button className="ospa-chip" ref={decline} onClick={() => advance(false)}>先不删</button>
                <button className="ospa-remove" onClick={() => advance(true)}>同意删除</button>
              </div>}
            </div>
            <CommandBox key={resetCount} disabled={busy} onRun={command} />
          </section>
        </div>
        <CurrentData {...session} reset={reset} />
      </div>
      <Installation />
    </>
  );
}
