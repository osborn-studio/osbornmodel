// v1 占位：本地 LightRAG 研究库的接口预留。v2 换成真实 graph-RAG 存取（spec §7）。
// 已由 research-store.ts 落地为本地沉淀库；本 stub 保留為接口占位。
import type { SearchOpts, SearchProvider, SearchResult } from "../types";

export class LightRagStubProvider implements SearchProvider {
  name = "lightrag-stub";
  async search(_query: string, _opts?: SearchOpts): Promise<SearchResult[]> {
    return [];
  }
}
