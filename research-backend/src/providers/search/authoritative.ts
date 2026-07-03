// 权威源后处理器（非搜索源）：权威域名浮顶 + 打 sourceType/domain 标；URL 归一化去重。
import type { SearchResult } from "../types";

export const AUTHORITY_DOMAINS = [
  "sec.gov", "cninfo.com.cn", "hkexnews.hk", "sse.com.cn",
  "szse.cn", "hkex.com.hk", "nasdaq.com", "nyse.com",
];

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function isAuthoritative(domain: string): boolean {
  const d = domain.replace(/^www\./, "");
  return AUTHORITY_DOMAINS.some((a) => d === a || d.endsWith(`.${a}`));
}

/** 权威结果浮顶（稳定排序：两段内部保持原相对顺序），并给权威结果补 sourceType/domain。 */
export function rerank(results: SearchResult[]): SearchResult[] {
  const auth: SearchResult[] = [];
  const rest: SearchResult[] = [];
  for (const r of results) {
    const domain = r.domain ?? hostnameOf(r.url);
    if (isAuthoritative(domain)) auth.push({ ...r, sourceType: "authoritative", domain });
    else rest.push(r);
  }
  return [...auth, ...rest];
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    u.hostname = u.hostname.replace(/^www\./, "");
    for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

/** 归一化 URL 去重，保留最先出现（即排名最高）的一条。 */
export function dedupe(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((r) => {
    const key = normalizeUrl(r.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
