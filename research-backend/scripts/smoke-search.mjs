// 实网冒烟（用真实 key，按需运行）：npx tsx --env-file=.env scripts/smoke-search.mjs
// 每条链一个查询；authoritative 断言 sec.gov 进 top3。
import { buildSearch } from "../src/providers/router.ts";

const search = buildSearch({
  provider: "router",
  apiKey: "",
  braveSearchKey: process.env.BRAVE_SEARCH_API_KEY ?? "",
  braveAnswerKey: process.env.BRAVE_ANSWER_API_KEY ?? "",
  anysearchKey: process.env.ANYSEARCH_API_KEY ?? "",
});

const cases = [
  { q: "NVIDIA 10-K annual report SEC", intent: undefined, expectTop3: "sec.gov" },
  { q: "宁德时代 最新 动态", intent: undefined },
  { q: "china data center market outlook", intent: undefined },
  { q: "CATL battery market research", intent: "context" },
];

let failed = 0;
for (const c of cases) {
  const out = await search.search(c.q, { intent: c.intent, maxResults: 6 });
  const top3 = out.slice(0, 3).map((r) => r.domain ?? "");
  const ok = out.length >= 1 && (!c.expectTop3 || top3.some((d) => d.endsWith(c.expectTop3)));
  if (!ok) failed++;
  console.log(`${ok ? "✅" : "❌"} [${c.intent ?? "auto"}] "${c.q}" → ${out.length} results; top: ${out[0]?.provider}/${out[0]?.domain} ${out[0]?.sourceType}`);
}
process.exit(failed ? 1 : 0);
