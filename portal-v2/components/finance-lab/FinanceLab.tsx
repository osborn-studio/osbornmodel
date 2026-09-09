"use client";
import { useDraftWarning } from "@/components/experience/useDraftWarning";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { LAB_SKILLS, skillById } from "@/lib/finance-lab/catalog";
import { sampleDraft } from "@/lib/finance-lab/model";
import { extendedSkill } from "@/lib/finance-lab-v2/catalog";
import ExtendedWorkspace from "@/components/finance-lab-v2/ExtendedWorkspace";
import BusinessEditor from "./BusinessEditor";
import ResultViews, { Sources } from "./ResultViews";
import { useLabSession } from "./useLabSession";
import "./lab.css";
export default function FinanceLab({
  initialSkill,
  initialRunId,
  allowedSkills,
  enabledSkills,
}: {
  initialSkill?: string;
  initialRunId?: string;
  allowedSkills: string[];
  enabledSkills: string[];
}) {
  const fallback =
    [
      "research.company-onepager",
      "equity.trading-comps",
      ...allowedSkills,
    ].find((id) => allowedSkills.includes(id)) ?? LAB_SKILLS[0].id;
  const selected = skillById(initialSkill ?? "")?.id ?? fallback;
  const extended = extendedSkill(selected),
    skill = skillById(selected)!,
    allowed =
      enabledSkills.includes(selected) && allowedSkills.includes(selected);
  const lastViewedSkill = useRef<string | null>(null);
  useEffect(() => {
    if (!allowed) {
      lastViewedSkill.current = null;
      return;
    }
    if (lastViewedSkill.current === selected || !skillById(selected)) return;
    // Ref survives StrictMode's effect re-run; a genuine A → B → A visit is recorded again.
    lastViewedSkill.current = selected;
    void fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body: JSON.stringify({ route: "/finance/lab", skillId: selected }),
    }).catch(() => {});
  }, [allowed, selected]);
  const session = useLabSession(selected, allowed && !extended, initialRunId),
    { s, draft, dirty, validation } = session;
  useDraftWarning(
    allowed &&
      !extended &&
      (dirty ||
        (!s.saved &&
          JSON.stringify(draft) !== JSON.stringify(sampleDraft(selected)))),
  );
  const draftMode = dirty
    ? "样例改编 / 用户提供"
    : s.saved
      ? s.saved.trial.mode === "sample"
        ? "固定合成样例"
        : "样例改编 / 用户提供"
      : JSON.stringify(draft) === JSON.stringify(sampleDraft(selected))
        ? "合成教学数据"
        : "样例改编 / 用户提供";
  const status = (id: string) =>
    !enabledSkills.includes(id)
      ? "待开放"
      : !allowedSkills.includes(id)
        ? "未授权"
        : "可运行";
  const formats =
    selected === "equity.trading-comps"
      ? ["csv", "json"]
      : skill.family === "review"
        ? ["html", "json", "csv"]
        : ["html", "json"];
  const history = s.history.filter(
    (h) =>
      selected !== "research.company-update" ||
      h.modelId === "finance-company-update",
  );
  return (
    <div className="finance-lab">
      <main className="lab-main">
        <div className="lab-workspace">
          {!extended && (
            <>
              <div className="lab-title">
                <div>
                  <p className="lab-eyebrow">SKILL WORKSPACE</p>
                  <h1>{skill.title}</h1>
                  <p className="lab-lead">{skill.useCase}</p>
                </div>
                <span className="lab-badge">{status(selected)}</span>
              </div>
              <p className="lab-limitation">能力边界 · {skill.limitation}</p>
              {!allowed ? (
                <section className="lab-panel lab-unavailable">
                  <h2>{status(selected)}</h2>
                  <p>
                    {!enabledSkills.includes(selected)
                      ? "此技能的服务器运行开关尚未启用。"
                      : "当前账号尚未获得这项技能的使用权限。权限由服务器核验。"}
                  </p>
                  <p>
                    <Link href="/">返回目录，选择已开放的能力 →</Link>
                  </p>
                </section>
              ) : (
                <>
                  <div className="lab-training">
                    <strong>练习指南</strong>
                    <p>{skill.exercise.text}</p>
                    <small>
                      样例背景：{skill.context}{" "}
                      合成数据仅供教学；改编后仍不代表真实公司事实。
                    </small>
                  </div>
                  <ol className="lab-steps" aria-label="当前试用进度">
                    <li
                      aria-current={
                        !s.busy && (!s.saved || dirty) ? "step" : undefined
                      }
                    >
                      <b>1</b>
                      <a href="#prepare-input">准备输入</a>
                    </li>
                    <li aria-current={s.busy ? "step" : undefined}>
                      <b>2</b>
                      {s.busy ? "请求处理中…" : "运行"}
                    </li>
                    <li
                      aria-current={
                        s.saved && !dirty && !s.busy ? "step" : undefined
                      }
                    >
                      <b>3</b>
                      <a href="#saved-result">核对结果</a>
                    </li>
                  </ol>
                  <section
                    id="prepare-input"
                    className="lab-panel"
                    aria-busy={s.busy}
                  >
                    <div className="lab-panel-heading">
                      <h2>1 / 准备输入</h2>
                      <span>草稿 · {draftMode}</span>
                    </div>
                    <p className="lab-muted">
                      直接编辑业务字段。数值留空不会当作
                      0；金额按字段所列币种与单位，比例有明确标记。提交后会检查数据是否完整、口径是否一致。
                    </p>
                    {selected === "research.company-update" && (
                      <label className="lab-field lab-baseline-select">
                        选择本人成功基线
                        <select
                          value={String(draft?.baselineRunId ?? "")}
                          disabled={s.busy}
                          onChange={(e) => {
                            if (e.target.value)
                              void session.baseline(e.target.value);
                          }}
                        >
                          <option value="">
                            先运行固定样例或选择已保留基线
                          </option>
                          {s.history.map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.createdAt} · {h.modelId} · {h.id}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <fieldset disabled={s.busy}>
                      {draft ? (
                        <BusinessEditor
                          key={selected}
                          skill={skill}
                          draft={draft}
                          onChange={(d) =>
                            session.update({
                              editor: JSON.stringify(d, null, 2),
                            })
                          }
                        />
                      ) : (
                        <p className="lab-empty">
                          {selected === "research.company-update"
                            ? "点击「运行固定样例」，先在云端保留基线及更新，再编辑当前快照。"
                            : "输入格式有误，请恢复教学输入，或打开下方高级编辑检查。"}
                        </p>
                      )}
                      <details className="lab-advanced">
                        <summary>导入与编辑完整输入（高级）</summary>
                        <p>
                          保留所有原始字段与来源引用；这里的修改同样作为用户输入提交。
                        </p>
                        <label className="lab-field">
                          导入 JSON 文件
                          <input
                            type="file"
                            accept=".json,application/json"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (!f) return;
                              if (f.size > 131072) {
                                session.update({ error: "文件超过 128 KiB。" });
                                return;
                              }
                              try {
                                const raw = await f.text();
                                JSON.parse(raw);
                                session.update({ editor: raw });
                              } catch {
                                session.update({
                                  error: "导入失败，请检查 JSON 格式。",
                                });
                              }
                            }}
                          />
                        </label>
                        <label className="lab-field">
                          完整输入 JSON
                          <textarea
                            rows={12}
                            maxLength={131072}
                            value={s.editor}
                            onChange={(e) =>
                              session.update({ editor: e.target.value })
                            }
                          />
                        </label>
                        {selected !== "research.company-update" && (
                          <button
                            type="button"
                            onClick={() =>
                              session.update({
                                editor: JSON.stringify(
                                  sampleDraft(selected),
                                  null,
                                  2,
                                ),
                              })
                            }
                          >
                            恢复教学输入
                          </button>
                        )}
                      </details>
                    </fieldset>
                    {validation.length > 0 && draft && (
                      <div role="alert" className="lab-validation">
                        <strong>请检查输入</strong>
                        <ul>
                          {validation.slice(0, 6).map((v, i) => (
                            <li key={i}>{v}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="lab-runbar">
                      <div>
                        <strong>2 / 云端运行</strong>
                        <small>结果返回并保存后，可继续核对来源与版本</small>
                      </div>
                      <div className="lab-actions">
                        <button
                          type="button"
                          disabled={s.busy}
                          onClick={() => session.run("sample")}
                        >
                          运行固定样例
                        </button>
                        <button
                          type="button"
                          className="lab-primary"
                          disabled={s.busy || validation.length > 0}
                          onClick={() => session.run("run")}
                        >
                          {s.busy ? "处理中…" : "运行当前输入"}
                        </button>
                      </div>
                    </div>
                    <p className="lab-muted">
                      「运行固定样例」使用原始教学数据；「运行当前输入」保留您的编辑，按样例改编
                      / 用户提供记录。
                    </p>
                  </section>
                  {s.error && (
                    <div role="alert" className="lab-error">
                      <p>{s.error}</p>
                      <button
                        type="button"
                        disabled={s.busy}
                        onClick={() =>
                          s.initialReadError && initialRunId
                            ? session.load(initialRunId)
                            : session.retry()
                        }
                      >
                        重试
                      </button>
                    </div>
                  )}
                  {s.notice && (
                    <p role="status" className="lab-notice">
                      {s.notice}
                    </p>
                  )}
                  <section id="saved-result" className="lab-panel lab-saved">
                    <div className="lab-panel-heading">
                      <h2>3 / 核对结果</h2>
                      <span>{s.saved ? "云端已保存" : "等待首次运行"}</span>
                    </div>
                    {dirty && (
                      <div className="lab-dirty" role="status">
                        <strong>输入已修改</strong> ·
                        下方仍是上一次保存结果。运行当前输入后才会生成新结果；导出和反馈只关联下方运行。
                      </div>
                    )}
                    {!s.saved ? (
                      <p className="lab-empty">
                        完成一次云端运行后，在这里查看计算结果、来源与版本。不会显示虚构输出。
                      </p>
                    ) : (
                      <>
                        <div className="lab-run-identity">
                          <span>
                            运行 <code>{s.saved.runId}</code>
                          </span>
                          <span>
                            保存模式：
                            {s.saved.trial.mode === "sample"
                              ? "固定合成样例"
                              : "样例改编 / 用户提供"}{" "}
                            · {String(s.saved.output.status)}
                          </span>
                        </div>
                        <div
                          role="tablist"
                          aria-label="保留结果视图"
                          className="lab-tabs"
                        >
                          {[
                            ["results", "计算结果"],
                            ["sources", "来源与原始数据"],
                            ["version", "版本与反馈"],
                          ].map(([key, title]) => (
                            <button
                              role="tab"
                              aria-selected={s.tab === key}
                              aria-controls={`lab-tab-${key}`}
                              key={key}
                              onClick={() => session.update({ tab: key })}
                            >
                              {title}
                            </button>
                          ))}
                        </div>
                        <div role="tabpanel" id={`lab-tab-${s.tab}`}>
                          {s.tab === "results" ? (
                            <ResultViews skillId={selected} saved={s.saved} />
                          ) : s.tab === "sources" ? (
                            <Sources saved={s.saved} />
                          ) : (
                            <div className="lab-version">
                              <h3>不可变运行证据</h3>
                              <dl>
                                <dt>固定内核版本</dt>
                                <dd>
                                  {s.saved.trial.version?.engineVersion ??
                                    "未返回"}
                                </dd>
                                <dt>运行编号</dt>
                                <dd>{s.saved.runId}</dd>
                                <dt>捕获模式</dt>
                                <dd>{s.saved.trial.mode}</dd>
                                <dt>重放状态</dt>
                                <dd>{s.saved.replayResult ?? "未返回"}</dd>
                              </dl>
                              <details>
                                <summary>发布摘要与输入摘要</summary>
                                <p>
                                  {s.saved.trial.version?.releaseDigest ??
                                    "未返回"}
                                </p>
                                <p>{s.saved.trial.inputDigest ?? "未返回"}</p>
                              </details>
                              <label className="lab-field">
                                对本次保留结果的反馈
                                <textarea
                                  maxLength={2000}
                                  rows={3}
                                  value={s.feedback}
                                  onChange={(e) =>
                                    session.update({ feedback: e.target.value })
                                  }
                                />
                              </label>
                              <div className="lab-actions">
                                <button
                                  disabled={s.busy}
                                  onClick={() => session.feedback("helpful")}
                                >
                                  有帮助
                                </button>
                                <button
                                  disabled={s.busy}
                                  onClick={() =>
                                    session.feedback("not-helpful")
                                  }
                                >
                                  需改进
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="lab-export">
                          <span>操作对象：已保存运行 {s.saved.runId}</span>
                          <div className="lab-actions">
                            {formats.map((format) => (
                              <button
                                disabled={
                                  s.busy ||
                                  (s.saved!.output.status === "blocked" &&
                                    (selected === "equity.trading-comps" ||
                                      format === "html"))
                                }
                                key={format}
                                onClick={() => session.exportRun(format)}
                              >
                                导出 {format.toUpperCase()}
                              </button>
                            ))}
                            <button
                              disabled={
                                s.busy || s.saved.output.status === "blocked"
                              }
                              onClick={() => session.run("replay")}
                            >
                              重放已保存运行
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </section>
                  <section className="lab-panel lab-history">
                    <div className="lab-panel-heading">
                      <h2>这项能力的运行记录</h2>
                      <button
                        disabled={s.busy}
                        onClick={() => session.refresh()}
                      >
                        刷新历史
                      </button>
                    </div>
                    <label className="lab-field">
                      读取保存结果
                      <select
                        disabled={s.busy}
                        value={
                          history.some((h) => h.id === s.saved?.runId)
                            ? s.saved!.runId
                            : ""
                        }
                        onChange={(e) => {
                          if (e.target.value) void session.load(e.target.value);
                        }}
                      >
                        <option value="">
                          {history.length
                            ? "选择一条已保留运行"
                            : "暂无保存记录"}
                        </option>
                        {history.map((h) => (
                          <option value={h.id} key={h.id}>
                            {h.createdAt} · {h.id}
                          </option>
                        ))}
                      </select>
                    </label>
                  </section>
                </>
              )}
            </>
          )}
          {extended && (
            <ExtendedWorkspace
              key={selected}
              skillId={selected}
              initialRunId={initialRunId}
              allowed={allowed}
            />
          )}
          <footer className="lab-footer">
            草稿在当前标签页内暂存，刷新或关闭后会丢失。请运行并保存需要保留的输入；已保存结果可从「我的运行」找回。
          </footer>
        </div>
      </main>
    </div>
  );
}
