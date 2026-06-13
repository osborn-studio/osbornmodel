import type { LlmProvider, SearchProvider } from "../providers/types";
import { parseJsonLoose } from "./json";

export interface Entity {
  canonicalName: string;
  listed: boolean;
  ticker?: string;
  website?: string;
  summary: string;
  isManufacturing: boolean;
  ambiguous: boolean;
  note?: string;
}

const SYSTEM = "你是一名严谨的投资研究分析师。只输出 JSON，不要输出任何其他文字。";

function entityPrompt(company: string, notes: string | undefined, context: string): string {
  return `请确认公司主体「${company}」${notes ? `（用户补充：${notes}）` : ""}。
${context ? `以下是检索到的参考信息：\n${context}\n` : ""}
输出严格 JSON（无法确认的字段可省略）：
{"canonicalName": "公司全称", "listed": true 或 false, "ticker": "股票代码",
 "website": "官网", "summary": "一句话简介", "isManufacturing": true 或 false,
 "ambiguous": true 或 false, "note": "如有同名歧义请说明你选择了哪个主体"}`;
}

export async function resolveEntity(
  company: string,
  notes: string | undefined,
  primary: LlmProvider,
  search: SearchProvider | undefined,
): Promise<Entity> {
  let raw: string;
  if (primary.generateWithSearch) {
    raw = (await primary.generateWithSearch({ system: SYSTEM, prompt: entityPrompt(company, notes, "") })).text;
  } else {
    let context = "";
    if (search) {
      const results = await search.search(`${company} 公司 简介 官网`, { maxResults: 5 });
      context = results.map((r) => `- ${r.title}（${r.url}）：${r.snippet}`).join("\n");
    }
    raw = await primary.generate({ system: SYSTEM, prompt: entityPrompt(company, notes, context) });
  }
  const parsed = parseJsonLoose<Partial<Entity>>(raw);
  if (!parsed?.canonicalName) throw new Error("实体确认失败：无法从模型输出解析公司主体");
  return {
    listed: false, summary: "", isManufacturing: false, ambiguous: false,
    ...parsed,
    canonicalName: parsed.canonicalName,
  };
}
