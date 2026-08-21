// Targeted, deterministic improvement hints derived from dimension results.
import type { AnalysisDetails, AnalysisResult, DimensionId } from "./types";

export interface DimensionMeta {
  id: DimensionId;
  name: string;
  hint: string;
}

export const DIMENSIONS: DimensionMeta[] = [
  { id: "depth", name: "深度", hint: "正文不足 5000 字只能拿到部分深度分：补充论证、案例与机制拆解，冲刺 2000/5000 字档位。" },
  { id: "data_indicators", name: "数据指标", hint: "加入具体数字、百分比或 ¥/$ 金额：1 个得 3 分、5 个得 7 分、10 个满分。" },
  { id: "domain_terms", name: "领域术语", hint: "在正文中自然使用领域术语（估值/DCF/临床/架构等）：1 个 2 分、2 个 5 分、5 个满分。" },
  { id: "citations", name: "引用溯源", hint: "标注来源、作者或“数据显示”等一级引用词可得 7 分；“据报道”等二级词得 4 分。" },
  { id: "headings", name: "章节结构", hint: "使用“一、二、三、”式中文编号小节：1 个得 5 分、3 个满分。" },
  { id: "lists", name: "列表结构", hint: "用 - 或 • 列出要点：1 条得 4 分、3 条满分。" },
  { id: "conclusion", name: "结论标记", hint: "以“总结/结论/综上/因此/建议/展望”收尾可得 7 分。" },
  { id: "research_value", name: "研究价值", hint: "标题与正文命中所选画像的主词/次词/三级词与加权词，四档合计满分 30 分；检查领域画像是否选对。" },
];

export function improvementHints(result: AnalysisResult): string[] {
  if (result.fast_rejected) {
    return ["正文少于 200 字或标题命中快拒词（早报/晚安/快讯/一图读懂/速看/速报/早安），不进入评分。补充正文长度并更换标题后重试。"];
  }
  const hints: string[] = [];
  for (const dim of DIMENSIONS) {
    const d = result.details[dim.id];
    if (d && d.score < d.max) hints.push(`${dim.name}（${d.score}/${d.max}）：${dim.hint}`);
  }
  return hints;
}

export function evidenceText(id: DimensionId, result: AnalysisResult): string {
  // Generic helper so each case below gets the exact per-dimension shape.
  const pick = <K extends DimensionId>(k: K): AnalysisDetails[K] | undefined =>
    result.details[k] as AnalysisDetails[K] | undefined;
  switch (id) {
    case "depth": {
      const d = pick(id);
      return d ? `${d.chars} 字 · 档位 ${d.label}` : "";
    }
    case "data_indicators":
    case "headings":
    case "lists": {
      const d = pick(id);
      return d ? `命中 ${d.count} 处` : "";
    }
    case "domain_terms": {
      const d = pick(id);
      return d && d.matched.length ? `命中：${d.matched.slice(0, 8).join("、")}` : "未命中术语";
    }
    case "citations": {
      const d = pick(id);
      return d && d.tier ? `命中 ${d.tier}` : "未命中引用标记";
    }
    case "conclusion": {
      const d = pick(id);
      return d && d.matched ? "命中结论标记" : "未命中结论标记";
    }
    case "research_value": {
      const d = pick(id);
      if (!d) return "";
      const tiers = Object.entries(d.tiers)
        .map(([tier, t]) => `${tier}${t.hit ? "✓" : "✗"}`)
        .join(" ");
      return `${tiers} · 画像 ${result.profile ?? "-"}`;
    }
  }
}
