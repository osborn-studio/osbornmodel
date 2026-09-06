// 巨潮资讯网公告查询源：直连权威源（无需 key），仅对含中文的查询有效。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;
const BASE = "http://www.cninfo.com.cn/new/hisAnnouncement/query";

interface Announcement {
  secCode: string;
  secName: string;
  announcementTitle: string;
  announcementTime: number;
  adjunctUrl: string;
  adjunctType?: string;
}

function mapAnnouncement(a: Announcement): SearchResult {
  const url = `https://static.cninfo.com.cn/${a.adjunctUrl}`;
  return {
    title: a.announcementTitle,
    url,
    snippet: `${a.secName}(${a.secCode}) 公告`,
    sourceType: "authoritative",
    date: new Date(a.announcementTime).toISOString().slice(0, 10),
    domain: hostnameOf(url),
    provider: "cninfo",
  };
}

export class CninfoProvider implements SearchProvider {
  name = "cninfo";

  constructor(private fetchFn: FetchFn = globalThis.fetch) {}

  async search(query: string, opts?: SearchOpts): Promise<SearchResult[]> {
    const body = new URLSearchParams({
      pageNum: "1",
      pageSize: String(opts?.maxResults ?? 5),
      column: "szse",
      tabName: "fulltext",
      searchkey: query,
      sortName: "time",
      sortType: "desc",
    }).toString();
    const res = await this.fetchFn(BASE, {
      method: "POST",
      redirect: "error",
      headers: { "User-Agent": "Mozilla/5.0", "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`cninfo ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { announcements?: Announcement[] };
    return (data.announcements ?? []).map(mapAnnouncement);
  }
}
