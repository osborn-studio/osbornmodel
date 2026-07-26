// RM-2 Task 4：容器入口的独立 abi/startup 门禁（docker-entrypoint.sh 第一步）。
// 与 src/index.ts 开头的 assertRuntime() 双保险：入口层先证 runtime.json 钉死的
// node/ABI 匹配且 better-sqlite3 可实载，才允许 exec 服务器进程。
// 失败 → 一行 FATAL + exit(78)（EX_CONFIG），容器绝不半初始化对外服务。
import { assertRuntime } from "../src/abi-check";

assertRuntime();
console.log(`[abi-gate] ok — node ${process.versions.node} (ABI ${process.versions.modules}), better-sqlite3 loaded`);
