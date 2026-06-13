import type { Citation, GenerateRequest, LlmProvider, SearchProvider, SearchResult } from "./types";

export interface MockRule {
  match: string | RegExp;
  reply: string;
  fail?: boolean;
}

// 阶段感知的内置默认回复：当未提供任何自定义规则时，让无规则的 mock 也能跑通整条流水线
// （router.buildLlm 构造的就是无规则 mock）。每条返回值满足对应阶段的契约（实体/校验需合法 JSON）。
// 关键词取自各阶段 prompt：entity「确认公司主体」、research「撰写本章节」、verify「复核」。
const STAGE_DEFAULTS: MockRule[] = [
  {
    match: "确认公司主体",
    reply: JSON.stringify({
      canonicalName: "（Mock）示例公司全称",
      listed: false,
      summary: "mock 模式生成的示例公司简介，仅供本地联调使用",
      isManufacturing: false,
      ambiguous: false,
    }),
  },
  { match: "撰写本章节", reply: "## 概述\n- 这是 mock 模式生成的示例章节内容\n- 正式部署请配置真实模型与搜索 provider" },
  { match: "复核", reply: JSON.stringify({ status: "verified", notes: "mock 模式默认通过" }) },
];

const DEFAULT_FALLBACK = "（mock 回复）";

export class MockLlm implements LlmProvider {
  name = "mock";
  calls: GenerateRequest[] = [];
  private readonly useStageDefaults: boolean;

  constructor(private rules: MockRule[] = [], private fallback = DEFAULT_FALLBACK) {
    // 仅当调用方既未提供规则、也未自定义 fallback 时启用阶段默认
    // （即 router.buildLlm 构造的纯默认 mock）。显式构造的 mock（含失败测试）不受影响。
    this.useStageDefaults = rules.length === 0 && fallback === DEFAULT_FALLBACK;
  }

  private pick(req: GenerateRequest): string {
    const hay = `${req.system ?? ""}\n${req.prompt}`;
    const match = (r: MockRule) => (typeof r.match === "string" ? hay.includes(r.match) : r.match.test(hay));
    // 1) 自定义规则优先（测试与显式编排走这里）
    for (const r of this.rules) {
      if (match(r)) {
        if (r.fail) throw new Error(`mock 故障: ${String(r.match)}`);
        return r.reply;
      }
    }
    // 2) 纯默认 mock：按阶段关键词回退到契约合法的内置默认
    if (this.useStageDefaults) {
      for (const r of STAGE_DEFAULTS) if (match(r)) return r.reply;
    }
    // 3) 兜底
    return this.fallback;
  }

  async generate(req: GenerateRequest): Promise<string> {
    this.calls.push(req);
    return this.pick(req);
  }

  async generateWithSearch(req: GenerateRequest): Promise<{ text: string; citations: Citation[] }> {
    this.calls.push(req);
    return { text: this.pick(req), citations: [{ title: "mock 来源", url: "https://example.com/mock" }] };
  }
}

export class MockSearch implements SearchProvider {
  name = "mock";
  constructor(
    private results: SearchResult[] = [{ title: "示例结果", url: "https://example.com/a", snippet: "示例摘要" }],
  ) {}

  async search(_query?: string, _opts?: { maxResults?: number }): Promise<SearchResult[]> {
    return this.results;
  }
}
