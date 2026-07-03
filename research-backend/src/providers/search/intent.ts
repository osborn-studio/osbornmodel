// 确定性意图分类（CN+EN 关键词）。权威 > 新闻 > 一般；context 永不自动判（仅调用方显式传入）。
import type { SearchIntent } from "../types";

// 注：\bSEC\b 可能误命中 "3.9 sec"，\bIR\b 可能误命中 "infrared" 缩写等宽松匹配，
// 对于容错优先的兜底路由器可接受，暂不做进一步收紧。
const AUTHORITATIVE_RE =
  /财报|年报|季报|中报|招股书|公告|监管|证监会|交易所|10-K|10-Q|8-K|20-F|6-K|prospectus|\bfilings?\b|annual report|quarterly report|earnings report|\bSEC\b|\bIR\b/i;
const NEWS_RE = /最新|新闻|动态|近期|今日|本周|快讯|breaking|latest|this week|today'?s|recent news|\bnews\b/i;

export function classifyIntent(query: string): SearchIntent {
  if (AUTHORITATIVE_RE.test(query)) return "authoritative";
  if (NEWS_RE.test(query)) return "news";
  return "general";
}
