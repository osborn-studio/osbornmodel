// RM-3A 测试夹具：独立进程，故意霸占 SQLite 写锁一段时间
// （tests/queue-concurrency.test.ts 的锁竞争用例）。
//
// 存在的理由：认领的互斥性靠的是 `BEGIN IMMEDIATE` + busy_timeout。
// 只断言"两个进程分到的任务不重叠"证明不了这条机制真的被走到 —— 那种结果
// 在完全没有竞争时同样成立。这里制造一个**确定的**写锁冲突：先拿住写锁不放，
// 父进程在此期间发起认领，于是必然走到"等锁"这条路径上。
//
// 用法：node --import tsx rm3a-lock-holder.ts <dbPath> <holdMs>
// 输出：LOCKED（拿到写锁时）→ RELEASED（释放时）
import Database from "better-sqlite3";

const [dbPath, holdRaw] = process.argv.slice(2);
const holdMs = Number(holdRaw ?? 400);

const d = new Database(dbPath);
d.pragma("busy_timeout = 10000");
d.exec("BEGIN IMMEDIATE");                       // 写锁到手
d.prepare("CREATE TABLE IF NOT EXISTS rm3a_lock_probe (id INTEGER PRIMARY KEY)").run();
process.stdout.write("LOCKED\n");

const end = Date.now() + holdMs;
while (Date.now() < end) { /* 同步霸占：不给事件循环任何机会提前释放 */ }

d.exec("COMMIT");
process.stdout.write("RELEASED\n");
