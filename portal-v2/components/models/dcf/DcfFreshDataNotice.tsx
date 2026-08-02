import type { DcfFreshData } from "@/lib/models/dcf/types";

const REASON: Record<Exclude<DcfFreshData["degradationReason"], null>, string> = {
  SEARCH_NOT_CONFIGURED: "搜索服务未配置",
  SEARCH_FAILED: "搜索服务调用失败",
};

export function DcfFreshDataNotice({ data }: { data: DcfFreshData }) {
  const degraded = data.status === "degraded";
  const empty = data.status === "empty";
  const title = degraded ? "最新资料服务已降级" : empty ? "未找到可用的最新资料" : "最新资料已记录";
  const detail = degraded
    ? `${data.degradationReason ? REASON[data.degradationReason] : "未知降级"}；估值仍已生成，但关键假设必须人工复核。`
    : empty
      ? "查询成功但没有返回可引用结果；估值使用模型推断与行业默认，请人工复核关键假设。"
      : `已保存 ${data.facts.length} 条可追溯资料，数据截至 ${data.asOf}。`;
  const palette = degraded || empty
    ? { border: "#e4b55c", background: "#fff9ec", title: "#815b12", text: "#755d31" }
    : { border: "#9cccb1", background: "#f1faf5", title: "#17623d", text: "#35664e" };

  return (
    <section
      role="status"
      aria-live="polite"
      style={{ marginTop: 16, border: `1px solid ${palette.border}`, background: palette.background, borderRadius: 12, padding: "12px 14px" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <strong style={{ color: palette.title, fontSize: 13 }}>{title}</strong>
        <span style={{ color: palette.text, fontSize: 11 }}>证据 {data.provenanceId}</span>
      </div>
      <p style={{ color: palette.text, fontSize: 12.5, marginTop: 5 }}>{detail}</p>
      {data.facts.length > 0 && (
        <ul style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", listStyle: "none", padding: 0, marginTop: 8 }}>
          {data.facts.map((fact, index) => (
            <li key={`${fact.source.url}-${index}`} style={{ fontSize: 12 }}>
              <a href={fact.source.url} target="_blank" rel="noreferrer" style={{ color: "var(--blue)", fontWeight: 600 }}>
                {fact.source.title}
              </a>
              {fact.source.date ? <span style={{ color: "var(--muted)", marginLeft: 5 }}>{fact.source.date}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
