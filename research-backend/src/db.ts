// RM-2 兼容层（plan §6 Step 2）：既有 import 路径 `./db` 在 RM-2 期间保持可用。
// 实现已迁至 storage/sqlite.ts（唯一 SQLite 实现），契约见 storage/port.ts。
// 本文件不得新增任何 raw 句柄暴露或 SQLite 依赖——只做重导出。
export { SqliteJobStorage as Db } from "./storage/sqlite";
export type {
  FreshDataRunInput,
  FreshDataRunRow,
  FreshDataRunStatus,
  JobPatch,
  JobRow,
  JobStatus,
  JobStorage,
  SectionRow,
} from "./storage/port";
