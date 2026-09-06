import type { GenerateRequest, LlmProvider } from "./types";

type FetchFn = typeof globalThis.fetch;

export class OpenAICompatProvider implements LlmProvider {
  name = "openai-compat";
  // 注意：刻意不实现 generateWithSearch —— 走 SearchProvider 检索注入路径

  constructor(
    private apiKey: string,
    private model: string,
    private baseUrl = "https://api.openai.com/v1",
    private fetchFn: FetchFn = globalThis.fetch,
  ) {}

  async generate(req: GenerateRequest): Promise<string> {
    const messages = [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      { role: "user", content: req.prompt },
    ];
    const res = await this.fetchFn(`${this.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST", redirect: "error",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: this.model, messages, max_tokens: req.maxTokens ?? 4000 }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) throw new Error(`openai-compat ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== "string") throw new Error("openai-compat: 响应缺少 message.content");
    return text;
  }
}
