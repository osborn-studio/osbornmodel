// SEC EDGAR 全文检索源：直连权威源（无需 key），仅对 EN/US 查询有效。
// 免费公开接口，但必须带 User-Agent，否则会被拒绝。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";
import { hostnameOf } from "./authoritative";

type FetchFn = typeof globalThis.fetch;
const BASE = "https://efts.sec.gov/LATEST/search-index";
const USER_AGENT = "OsbornResearch admin@osbornmodel.com";

interface EdgarOpts extends SearchOpts {
  /** 限定表单类型，如 ["10-K","10-Q","8-K","20-F"] */
  forms?: string[];
}

interface EdgarHit {
  _id: string;
  _source: {
    ciks?: string[];
    display_names?: string[];
    file_date?: string;
    period_ending?: string;
    root_forms?: string[];
    file_type?: string;
  };
}

/** 由 _id（"<accession-with-dashes>:<filename>"）与 ciks[0] 构造 EDGAR 文档 URL。 */
function buildUrl(hit: EdgarHit): string {
  const [accessionWithDashes, filename] = hit._id.split(":");
  const accession = accessionWithDashes.replace(/-/g, "");
  const cik = parseInt(hit._source.ciks?.[0] ?? "0", 10);
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accession}/${filename}`;
}

function mapHit(hit: EdgarHit): SearchResult {
  const src = hit._source;
  const displayName = src.display_names?.[0] ?? "";
  const form = src.root_forms?.[0] ?? src.file_type ?? "";
  const date = src.file_date ?? "";
  const url = buildUrl(hit);
  return {
    title: [displayName, form, date].filter(Boolean).join(" ").trim(),
    url,
    snippet: `${displayName} · ${src.root_forms?.join("/") || src.file_type || ""} · ${src.period_ending ?? ""}`.trim(),
    sourceType: "authoritative",
    date,
    domain: hostnameOf(url),
    provider: "edgar",
  };
}

export class EdgarProvider implements SearchProvider {
  name = "edgar";

  constructor(private fetchFn: FetchFn = globalThis.fetch) {}

  async search(query: string, opts?: EdgarOpts): Promise<SearchResult[]> {
    const params = new URLSearchParams({ q: query });
    if (opts?.forms?.length) params.set("forms", opts.forms.join(","));
    const res = await this.fetchFn(`${BASE}?${params.toString()}`, {
      redirect: "error",
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`edgar ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { hits?: { hits?: EdgarHit[] } };
    return (data.hits?.hits ?? []).map(mapHit);
  }
}
