"use client";
import { z } from "zod";
// A structural editor schema allows empty numeric cells while the engine validator
// continues to reject them. Incomplete edits must never silently become zero.
const period = z.object({ start: z.string(), end: z.string() }).passthrough();
const fact = z
  .object({
    id: z.string(),
    metric: z.string(),
    role: z.string(),
    value: z.number().nullable(),
    entity: z.string(),
    period,
    currency: z.string(),
    unit: z.string(),
    basis: z.string(),
    sourceId: z.string(),
    locator: z.string(),
  })
  .passthrough();
const schema = z
  .object({
    entity: z.string(),
    asOf: z.string(),
    periods: z.object({ current: period, prior: period }).passthrough(),
    facts: z.array(fact),
    sources: z.array(
      z
        .object({
          id: z.string(),
          title: z.string(),
          url: z.string(),
          filedAt: z.string(),
        })
        .passthrough(),
    ),
    thesis: z.array(
      z
        .object({
          id: z.string(),
          text: z.string(),
          createdAt: z.string(),
          rule: z
            .object({
              metric: z.string(),
              operator: z.string(),
              threshold: z.number().nullable(),
            })
            .passthrough()
            .optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();
const metrics: Record<string, string> = {
  revenue: "营业收入",
  net_income: "净利润",
  operating_cash_flow: "经营现金流",
  capex: "资本开支",
};
export default function FactsEditor({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    return (
      <p className="lab-muted">
        完整输入的结构不完整。请恢复固定案例，或在高级编辑中修正后继续使用表单。
      </p>
    );
  const d = parsed.data;
  function editFact(index: number, field: string, value: unknown) {
    onChange({
      ...d,
      facts: d.facts.map((f, i) =>
        i === index ? { ...f, [field]: value } : f,
      ),
    });
  }
  return (
    <div className="quality-facts-editor">
      <div className="lab-fields">
        <label className="lab-field">
          公司 / 主体
          <input
            value={d.entity}
            onChange={(e) =>
              onChange({
                ...d,
                entity: e.target.value,
                facts: d.facts.map((f) => ({ ...f, entity: e.target.value })),
              })
            }
          />
        </label>
        <label className="lab-field">
          信息截止日期
          <input
            type="date"
            value={d.asOf}
            onChange={(e) => onChange({ ...d, asOf: e.target.value })}
          />
        </label>
      </div>
      <div className="quality-periods">
        {(["current", "prior"] as const).map((key) => (
          <fieldset key={key}>
            <legend>{key === "current" ? "本期" : "上期"}期间</legend>
            <div className="lab-fields">
              {(["start", "end"] as const).map((field) => (
                <label className="lab-field" key={field}>
                  {field === "start" ? "开始日期" : "结束日期"}
                  <input
                    type="date"
                    value={d.periods[key][field]}
                    onChange={(e) => {
                      const old = d.periods[key],
                        next = { ...old, [field]: e.target.value };
                      onChange({
                        ...d,
                        periods: { ...d.periods, [key]: next },
                        facts: d.facts.map((f) =>
                          f.period.start === old.start &&
                          f.period.end === old.end
                            ? { ...f, period: next }
                            : f,
                        ),
                      });
                    }}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="eq-scroll">
        <table className="quality-facts-table">
          <caption>财务事实 · 金额按每行的币种与单位填写</caption>
          <thead>
            <tr>
              <th>指标</th>
              <th>期间</th>
              <th>金额</th>
              <th>币种 / 单位</th>
              <th>来源</th>
            </tr>
          </thead>
          <tbody>
            {d.facts.map((f, i) => {
              const label =
                f.period.start === d.periods.current.start &&
                f.period.end === d.periods.current.end
                  ? "本期"
                  : f.period.start === d.periods.prior.start &&
                      f.period.end === d.periods.prior.end
                    ? "上期"
                    : f.period.end;
              return (
                <tr key={f.id}>
                  <th scope="row">{metrics[f.metric] ?? f.metric}</th>
                  <td>
                    {label}
                    {f.role !== "actual" ? " · 预期" : ""}
                  </td>
                  <td>
                    <input
                      type="number"
                      step="any"
                      aria-label={`${label}${metrics[f.metric] ?? f.metric}`}
                      value={f.value ?? ""}
                      onChange={(e) =>
                        editFact(
                          i,
                          "value",
                          e.target.value === "" ? null : Number(e.target.value),
                        )
                      }
                    />
                  </td>
                  <td>
                    <div className="quality-unit">
                      <input
                        aria-label={`${label}${metrics[f.metric] ?? f.metric}币种`}
                        value={f.currency}
                        onChange={(e) =>
                          editFact(i, "currency", e.target.value.toUpperCase())
                        }
                      />
                      <select
                        aria-label={`${label}${metrics[f.metric] ?? f.metric}单位`}
                        value={f.unit}
                        onChange={(e) => editFact(i, "unit", e.target.value)}
                      >
                        <option value="ones">元</option>
                        <option value="thousands">千</option>
                        <option value="millions">百万</option>
                      </select>
                    </div>
                  </td>
                  <td>
                    <details>
                      <summary>核对来源</summary>
                      <label className="lab-field">
                        来源
                        <select
                          value={f.sourceId}
                          onChange={(e) =>
                            editFact(i, "sourceId", e.target.value)
                          }
                        >
                          {!d.sources.some((s) => s.id === f.sourceId) && (
                            <option value={f.sourceId}>
                              未匹配来源：{f.sourceId || "未填写"}
                            </option>
                          )}
                          {d.sources.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.title}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="lab-field">
                        页码或表格位置
                        <input
                          value={f.locator}
                          onChange={(e) =>
                            editFact(i, "locator", e.target.value)
                          }
                        />
                      </label>
                      <label className="lab-field">
                        会计口径
                        <input
                          value={f.basis}
                          onChange={(e) => editFact(i, "basis", e.target.value)}
                        />
                      </label>
                    </details>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="lab-muted">
        资本开支填写流出金额的正数。空白值会阻止运行；修改样例后，请同步核对来源与口径。
      </p>
      <details className="lab-advanced">
        <summary>来源资料与判断条件</summary>
        {d.sources.map((s, i) => (
          <fieldset key={s.id} className="quality-source">
            <legend>来源 {i + 1}</legend>
            {(["title", "url", "filedAt"] as const).map((field) => (
              <label className="lab-field" key={field}>
                {
                  { title: "资料名称", url: "资料网址", filedAt: "发布日期" }[
                    field
                  ]
                }
                <input
                  type={field === "filedAt" ? "date" : "text"}
                  value={s[field]}
                  onChange={(e) =>
                    onChange({
                      ...d,
                      sources: d.sources.map((source, n) =>
                        n === i
                          ? { ...source, [field]: e.target.value }
                          : source,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </fieldset>
        ))}
        {d.thesis.map((t, i) => (
          <fieldset className="quality-source" key={t.id}>
            <legend>判断条件 {i + 1}</legend>
            <label className="lab-field">
              判断说明
              <textarea
                rows={2}
                value={t.text}
                onChange={(e) =>
                  onChange({
                    ...d,
                    thesis: d.thesis.map((item, n) =>
                      n === i ? { ...item, text: e.target.value } : item,
                    ),
                  })
                }
              />
            </label>
            {t.rule && (
              <label className="lab-field">
                {t.rule.metric === "cash_conversion" ? "现金转化率" : "净利率"}
                {t.rule.operator === "gte" ? "至少" : "至多"}（比值，25% 填
                0.25）
                <input
                  type="number"
                  step="any"
                  value={t.rule.threshold ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...d,
                      thesis: d.thesis.map((item, n) =>
                        n === i
                          ? {
                              ...item,
                              rule: {
                                ...item.rule!,
                                threshold:
                                  e.target.value === ""
                                    ? null
                                    : Number(e.target.value),
                              },
                            }
                          : item,
                      ),
                    })
                  }
                />
              </label>
            )}
          </fieldset>
        ))}
      </details>
    </div>
  );
}
