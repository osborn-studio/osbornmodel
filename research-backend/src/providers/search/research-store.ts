// RM-2 兼容层（plan §6 Step 3）：既有 import 路径 `research-store` 在 RM-2 期间保持可用。
// FTS5 实现已迁至 sqlite-corpus.ts（唯一实现），契约见 corpus-port.ts。
// 本文件不得引入任何 SQLite 依赖——只做重导出。
export { ResearchStoreProvider, SqliteCorpusSearch as ResearchStore } from "./sqlite-corpus";
export type { CorpusSearch } from "./corpus-port";
