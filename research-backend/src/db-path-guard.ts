// RM-2 Task 4（plan §8 / ADR-RM-003 §6）：生产模式数据库路径守卫。
// 单写者约束的代码层执行面：生产（NODE_ENV=production，容器内由 Dockerfile 固定）
// 只允许挂载数据根（DATA_ROOT，默认 /var/lib/osbornmodel）之内的普通文件路径。
// 拒绝 :memory: / file: URI / 相对路径 / .. 逃逸 / 符号链接逃逸 / 未挂载数据根。
// 全部违规 → 抛错，由 initOrExit("config") 收敛为 FATAL + exit(78)（fail-closed）。
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const DEFAULT_DATA_ROOT = "/var/lib/osbornmodel";

/** 把 path 中已存在的最深祖先 realpath 化，再拼回剩余段 —— 文件本身可以尚不存在（新卷首启）。 */
function realpathDeepest(p: string): string {
  let existing = p;
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) return p; // 到根仍不存在（理论不可达：/ 恒存在）
    existing = parent;
  }
  const real = realpathSync(existing);
  const rest = relative(existing, p);
  return rest ? join(real, rest) : real;
}

/**
 * 生产模式校验并返回解析后的数据库路径。
 * @throws 任何越界/非法形态，错误信息点名 DATA_ROOT 与给定路径。
 */
export function resolveProductionDbPath(rawDbPath: string, rawDataRoot: string): string {
  const dataRoot = rawDataRoot || DEFAULT_DATA_ROOT;
  if (!rawDbPath) throw new Error(`生产模式必须提供 DATABASE_PATH（数据根 DATA_ROOT=${dataRoot} 内的绝对路径）`);
  if (rawDbPath === ":memory:" || rawDbPath.includes(":memory:")) {
    throw new Error("生产模式拒绝 :memory: 数据库（单写者持久卷契约，ADR-RM-003）");
  }
  if (rawDbPath.startsWith("file:") || rawDbPath.includes("?")) {
    throw new Error(`生产模式拒绝 URI 形态数据库路径（只接受普通文件路径）：${rawDbPath}`);
  }
  if (!isAbsolute(rawDbPath)) {
    throw new Error(`生产模式 DATABASE_PATH 必须是绝对路径（absolute path required），得到：${rawDbPath}`);
  }
  const rootResolved = resolve(dataRoot);
  if (!existsSync(rootResolved)) {
    throw new Error(`数据根 DATA_ROOT=${rootResolved} 不存在（持久卷未挂载？）—— 拒绝启动（fail-closed）`);
  }
  const rootReal = realpathSync(rootResolved);
  const candidate = realpathDeepest(resolve(rawDbPath));
  const rel = relative(rootReal, candidate);
  if (rel === "" || rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) {
    throw new Error(
      `生产模式 DATABASE_PATH 必须位于数据根 DATA_ROOT=${rootReal} 之内（符号链接解析后校验）；` +
        `拒绝：${rawDbPath} → ${candidate}`,
    );
  }
  // checker P1（TOCTOU 缩面）：返回并让调用方打开【校验过的规范路径】而非原始路径 ——
  // 已存在的符号链接组件在此处已被解掉，open 时不再重走原始链接。
  // 剩余竞态（校验后有人在容器内换链接）需要容器内并存的写者；本容器单进程 + 非 root，
  // 且平台层（Render disk 单实例）禁止第二写者（ADR-RM-003 §6），残余风险接受并记录。
  return candidate;
}
