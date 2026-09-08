"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CATEGORIES } from "@/lib/experience/catalog";
import type { SkillCard } from "@/lib/experience/availability";

export default function SkillDirectory({ skills }: { skills: SkillCard[] }) {
  const params = useSearchParams();
  const urlQuery = (params.get("q") ?? "").slice(0, 200),
    category = CATEGORIES.some((c) => c.id === params.get("category"))
      ? params.get("category")!
      : "",
    readyOnly = params.get("ready") === "1";
  const [query, setQuery] = useState(urlQuery);
  useEffect(() => {
    // Next publishes native history changes in a transition. An older URL render
    // must never overwrite a newer urgent input value (including IME composition).
    const currentQuery = (
      new URLSearchParams(window.location.search).get("q") ?? ""
    ).slice(0, 200);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reconcile external browser navigation, while rejecting stale transition renders.
    if (urlQuery === currentQuery) setQuery(urlQuery);
  }, [urlQuery]);
  function filter(next: { category?: string; ready?: boolean; q?: string }) {
    const cat = next.category ?? category,
      ready = next.ready ?? readyOnly,
      q = next.q ?? query;
    setQuery(q);
    const search = new URLSearchParams();
    if (cat) search.set("category", cat);
    if (ready) search.set("ready", "1");
    if (q) search.set("q", q);
    const encoded = search.toString();
    window.history.replaceState(null, "", encoded ? `/?${encoded}` : "/");
  }
  const matching = skills.filter(
    (s) =>
      (!category || s.category === category) &&
      (!readyOnly || s.state === "ready") &&
      `${s.title} ${s.description} ${s.input} ${s.output}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const available = matching.filter((s) => s.state !== "unavailable"),
    held = matching.filter((s) => s.state === "unavailable");
  const groups = category
    ? CATEGORIES.filter((c) => c.id === category)
    : CATEGORIES;
  return (
    <main className="skill-directory">
      <div className="directory-intro">
        <div>
          <p className="experience-kicker">SKILL PLAYGROUND</p>
          <h1>
            让好用的 Skill，
            <br />
            成为你顺手的工具。
          </h1>
          <p className="directory-lead">
            选一个任务，从样例开始。改一改输入，看看它能为你做什么。
          </p>
        </div>
        <ol className="directory-how" aria-label="试用流程">
          <li>
            <span>01</span>
            <div>
              <strong>找到要做的事</strong>
              <small>按用途选一项能力</small>
            </div>
          </li>
          <li>
            <span>02</span>
            <div>
              <strong>试试你的输入</strong>
              <small>用表单、材料或分步向导操作</small>
            </div>
          </li>
          <li>
            <span>03</span>
            <div>
              <strong>核对结果，再调整</strong>
              <small>查看来源，保留有用的输出</small>
            </div>
          </li>
        </ol>
      </div>
      <section className="directory-tools" aria-label="筛选能力">
        <div className="directory-tools-top">
          <label className="directory-search">
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
            >
              <circle
                cx="10"
                cy="10"
                r="6"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path d="m15 15 5 5" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            <span className="sr-only">搜索能力或用途</span>
            <input
              type="search"
              placeholder="想做什么？试试“财报”“估值”“文章”…"
              value={query}
              maxLength={200}
              onChange={(e) => filter({ q: e.target.value })}
            />
          </label>
          <label className="directory-ready">
            <input
              type="checkbox"
              checked={readyOnly}
              onChange={(e) => filter({ ready: e.target.checked })}
            />
            只看我可试用的
          </label>
        </div>
        <div
          className="directory-categories"
          role="group"
          aria-label="按用途筛选"
        >
          <button
            type="button"
            aria-pressed={!category}
            onClick={() => filter({ category: "" })}
          >
            全部用途
          </button>
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.id}
              onClick={() => filter({ category: c.id })}
            >
              {c.title}
            </button>
          ))}
        </div>
      </section>
      <p className="directory-count" role="status">
        {query ? `“${query}” · ` : ""}
        {available.length} 项能力{readyOnly ? "可立即试用" : "可查看或试用"}
        <span>授权状态按当前账户显示</span>
      </p>
      {groups.map((c) => {
        const items = available.filter((s) => s.category === c.id);
        return items.length ? (
          <section
            key={c.id}
            className="directory-group"
            aria-labelledby={`group-${c.id}`}
          >
            <header>
              <span className="category-symbol" aria-hidden="true">
                {c.symbol}
              </span>
              <div>
                <h2 id={`group-${c.id}`}>
                  {c.title}
                  <small>{items.length.toString().padStart(2, "0")}</small>
                </h2>
                <p>{c.description}</p>
              </div>
            </header>
            <div className="skill-list">
              {items.map((s) => (
                <SkillRow key={s.id} skill={s} />
              ))}
            </div>
          </section>
        ) : null;
      })}
      {!available.length && (
        <div className="directory-empty">
          <h2>还没有匹配的能力</h2>
          <p>换一个任务关键词，或取消筛选再看看。</p>
          <button
            type="button"
            onClick={() => filter({ q: "", category: "", ready: false })}
          >
            清除筛选
          </button>
        </div>
      )}
      {held.length > 0 && (
        <details className="directory-held">
          <summary>{held.length} 项能力暂未开放</summary>
          <p>这些能力当前不提供试用。开放后会出现在上面的能力目录中。</p>
          <ul>
            {held.map((s) => (
              <li key={s.id}>{s.title}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="directory-hub-note">
        <span>想把这些能力带到自己的工作流？</span>
        <a
          href="https://osbornhub.com"
          target="_blank"
          rel="noopener noreferrer"
        >
          到 OsbornHub 获取 Skills ↗
        </a>
      </div>
    </main>
  );
}
function SkillRow({ skill: s }: { skill: SkillCard }) {
  return (
    <Link href={s.route} className="skill-row">
      <div className="skill-row-title">
        <h3>{s.title}</h3>
        <span className={`experience-state ${s.state}`}>
          {s.state === "ready" ? "可试用" : "需要授权"}
        </span>
      </div>
      <div className="skill-row-description">
        <p>{s.description}</p>
        <small>
          <span>输入</span>
          {s.input}
          <b aria-hidden="true">→</b>
          <span>得到</span>
          {s.output}
        </small>
        {s.id === "finance.earnings-interpretation" && (
          <small className="skill-mode-note">
            含标准解读与财报质量两种模式
          </small>
        )}
      </div>
      <span className="skill-row-arrow" aria-hidden="true">
        ↗
      </span>
    </Link>
  );
}
