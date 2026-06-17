import { parseJsonLoose } from "./pipeline/json";
import type { LlmProvider } from "./providers/types";

export interface Slide {
  title: string;
  bullets: string[];
  notes?: string;
}

export interface Deck {
  title: string;
  subtitle: string;
  slides: Slide[];
}

const SYSTEM =
  "你是一名资深的投行/创投顾问，擅长把杂乱的项目资料提炼成结构清晰、逻辑严谨的项目介绍幻灯片（pitch deck）。" +
  "你只输出严格 JSON，不要输出任何解释文字、不要使用 Markdown 代码围栏。";

const SCHEMA_HINT =
  '严格按此 JSON 结构输出：{"title":"封面主标题","subtitle":"副标题/一句话定位",' +
  '"slides":[{"title":"页标题","bullets":["要点1","要点2"],"notes":"演讲备注，可选"}]}。' +
  "bullets 每条精炼成短句；slides 数组为有序的幻灯片序列。除该 JSON 外不要输出任何内容。";

function buildPrompt(args: { material: string; instruction?: string; currentDeck?: Deck }): string {
  const { material, instruction, currentDeck } = args;
  if (currentDeck && instruction) {
    return [
      "下面是现有的项目介绍 deck（JSON）以及用户的调整指令。请根据调整指令修改现有 deck，",
      "保留未被指令涉及的内容，仅按指令调整相应部分，输出修改后的完整 deck。",
      "",
      "【现有 deck】",
      JSON.stringify(currentDeck),
      "",
      "【调整指令】",
      instruction,
      "",
      "【原始项目资料（供参考）】",
      material || "（无）",
      "",
      SCHEMA_HINT,
    ].join("\n");
  }
  return [
    "请根据以下项目资料生成一份 8-12 页的项目介绍 deck，",
    "通常应覆盖：封面、项目概述、市场机会、解决方案/产品、核心亮点、商业模式/财务、团队、结论与展望 等章节。",
    "每页给出清晰的标题与 3-6 条要点。",
    "",
    "【项目资料】",
    material || "（无）",
    "",
    SCHEMA_HINT,
  ].join("\n");
}

function coerceDeck(raw: unknown): Deck | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.slides)) return null;
  const slides: Slide[] = [];
  for (const s of o.slides) {
    if (!s || typeof s !== "object") continue;
    const so = s as Record<string, unknown>;
    const title = typeof so.title === "string" ? so.title : "";
    const bullets = Array.isArray(so.bullets) ? so.bullets.filter((b): b is string => typeof b === "string") : [];
    const notes = typeof so.notes === "string" ? so.notes : undefined;
    if (!title && bullets.length === 0) continue;
    slides.push({ title, bullets, ...(notes ? { notes } : {}) });
  }
  if (slides.length === 0) return null;
  return {
    title: typeof o.title === "string" ? o.title : "项目介绍",
    subtitle: typeof o.subtitle === "string" ? o.subtitle : "",
    slides,
  };
}

/**
 * 调用主模型生成（或按调整指令修改）项目介绍 deck。
 * 提供 currentDeck + instruction 时走「修改现有 deck」分支，否则按资料新建。
 */
export async function generateDeck(
  primary: LlmProvider,
  args: { material: string; instruction?: string; currentDeck?: Deck },
): Promise<Deck> {
  const text = await primary.generate({ system: SYSTEM, prompt: buildPrompt(args), maxTokens: 4000 });
  const parsed = parseJsonLoose<unknown>(text);
  const deck = coerceDeck(parsed);
  if (!deck) throw new Error("生成 deck 失败：模型输出无法解析为合法 JSON");
  return deck;
}
