// RM-2 Task 6：容器入口从**挂载文件**加载密钥（docker-entrypoint.sh）。
//
// 为什么存在：唯一的替代方案 `docker run --env-file` 会把每一个密钥值写进
// /var/lib/docker/.../config.v2.json —— 那在 Lighthouse 上位于**未加密的系统盘**。
// 入口自己读取一个只读挂载的文件后，docker 元数据里一个密钥值都不会出现。
//
// 本文件是黑盒测试：用一个假的 `node` 垫片（PATH 前置）真实执行 docker-entrypoint.sh，
// 垫片在 abi 门禁与服务器两个阶段各 dump 一次 env，从而能断言
//   (a) 门禁先于密钥加载运行（顺序决策），
//   (b) 服务器进程最终看到的环境（优先级规则），
//   (c) 失败路径上服务器**从未**被 exec（fail-closed，不带半套配置起服务）。
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(here, "..");
const entrypoint = join(backendRoot, "docker-entrypoint.sh");

const tmp = mkdtempSync(join(tmpdir(), "rm2-entrypoint-"));
const binDir = join(tmp, "bin");
mkdirSync(binDir, { recursive: true });

// 假 node：abi 门禁阶段与服务器阶段各打一个标记 + 一份 env dump。
writeFileSync(
  join(binDir, "node"),
  `#!/bin/sh
for a in "$@"; do
  case "$a" in
    *abi-gate*) echo "MARK:abi-gate"; env; exit 0 ;;
    *src/index.ts*) echo "MARK:server"; env; exit 0 ;;
  esac
done
exit 0
`,
);
chmodSync(join(binDir, "node"), 0o755);

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let seq = 0;
/** 写一个夹具密钥文件，返回其绝对路径。 */
function fixture(content: string, mode = 0o600): string {
  const p = join(tmp, `secrets-${seq++}.env`);
  writeFileSync(p, content);
  chmodSync(p, mode);
  return p;
}

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
  /** 服务器阶段（MARK:server 之后）的 env dump；未启动则为 undefined。 */
  serverEnv?: Record<string, string>;
  /** abi 门禁阶段的 env dump；未运行则为 undefined。 */
  gateEnv?: Record<string, string>;
}

function parseEnvBlock(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of block.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

function run(opts: { secretsFile?: string; env?: Record<string, string>; shell?: string } = {}): Run {
  const env: Record<string, string> = {
    PATH: `${binDir}:/usr/bin:/bin`,
    ...(opts.secretsFile === undefined ? {} : { SECRETS_ENV_FILE: opts.secretsFile }),
    ...(opts.env ?? {}),
  };
  const res = spawnSync(opts.shell ?? "/bin/sh", [entrypoint], { cwd: tmp, env, encoding: "utf8" });
  const stdout = res.stdout ?? "";
  const gateIdx = stdout.indexOf("MARK:abi-gate");
  const serverIdx = stdout.indexOf("MARK:server");
  const r: Run = { status: res.status, stdout, stderr: res.stderr ?? "" };
  if (gateIdx >= 0) {
    const end = serverIdx > gateIdx ? serverIdx : stdout.length;
    r.gateEnv = parseEnvBlock(stdout.slice(gateIdx + "MARK:abi-gate".length, end));
  }
  if (serverIdx >= 0) r.serverEnv = parseEnvBlock(stdout.slice(serverIdx + "MARK:server".length));
  return r;
}

describe("密钥文件缺失 —— 开发/CI 完全不受影响", () => {
  it("默认路径 /run/secrets/backend.env 不存在时静默跳过，门禁与服务器照常运行", () => {
    const r = run();
    expect(r.status).toBe(0);
    expect(r.gateEnv).toBeDefined();
    expect(r.serverEnv).toBeDefined();
    expect(r.stderr).not.toMatch(/FATAL/);
  });

  it("显式 SECRETS_ENV_FILE 指向不存在的路径 → 同样静默跳过（不 fail）", () => {
    const r = run({ secretsFile: join(tmp, "definitely-absent.env") });
    expect(r.status).toBe(0);
    expect(r.serverEnv).toBeDefined();
    expect(r.stderr).not.toMatch(/FATAL/);
  });
});

describe("加载语义", () => {
  it("KEY=VALUE、注释、空行、引号、含 = 的值、空值都被正确导出给服务器进程", () => {
    const f = fixture(
      [
        "# RM-2 shadow secrets",
        "",
        "BACKEND_API_KEY=abc123",
        'PRIMARY_BASE_URL="https://api.deepseek.com/v1"',
        "QUOTED_SINGLE='hello world'",
        "DOUBLE_QUOTED=\"hello world\"",
        "WITH_EQUALS=a=b=c",
        "EMPTY=",
        "  INDENTED=ok",
        "\t# 缩进注释",
      ].join("\n") + "\n",
    );
    const r = run({ secretsFile: f });
    expect(r.status).toBe(0);
    expect(r.serverEnv?.BACKEND_API_KEY).toBe("abc123");
    expect(r.serverEnv?.PRIMARY_BASE_URL).toBe("https://api.deepseek.com/v1");
    expect(r.serverEnv?.QUOTED_SINGLE).toBe("hello world");
    expect(r.serverEnv?.DOUBLE_QUOTED).toBe("hello world");
    expect(r.serverEnv?.WITH_EQUALS).toBe("a=b=c");
    expect(r.serverEnv?.EMPTY).toBe("");
    expect(r.serverEnv?.INDENTED).toBe("ok");
  });

  it("末行无换行符也被加载（不吞最后一条密钥）", () => {
    const f = fixture("A=1\nLAST_ONE=tail");
    const r = run({ secretsFile: f });
    expect(r.status).toBe(0);
    expect(r.serverEnv?.LAST_ONE).toBe("tail");
  });

  it("成功日志只报数量与路径，绝不打印变量值", () => {
    const f = fixture("BACKEND_API_KEY=s3cr3t-value-xyz\n");
    const r = run({ secretsFile: f });
    expect(r.status).toBe(0);
    // 入口自己的输出 = stderr + 第一个 MARK 之前的 stdout（MARK 之后是垫片的 env dump，
    // 那是测试夹具自己打印的，不是入口打印的）。
    const own = `${r.stderr}${r.stdout.slice(0, Math.max(0, r.stdout.indexOf("MARK:")))}`;
    expect(own).not.toContain("s3cr3t-value-xyz");
    expect(own).toMatch(/加载 1 个变量/);
  });
});

describe("优先级规则：文件覆盖既有进程环境（file-wins，已文档化）", () => {
  it("同名变量既在进程环境又在文件中 → 文件值胜出", () => {
    const f = fixture("CONTESTED=from-file\n");
    const r = run({ secretsFile: f, env: { CONTESTED: "from-process-env" } });
    expect(r.status).toBe(0);
    expect(r.serverEnv?.CONTESTED).toBe("from-file");
  });

  it("只在进程环境中的变量原样保留（文件不清空环境）", () => {
    const f = fixture("CONTESTED=from-file\n");
    const r = run({ secretsFile: f, env: { CONTESTED: "x", ONLY_IN_ENV: "kept" } });
    expect(r.serverEnv?.ONLY_IN_ENV).toBe("kept");
  });
});

describe("顺序：abi/startup 门禁先于密钥加载", () => {
  it("门禁阶段的环境里还没有文件里的密钥，服务器阶段才有", () => {
    const f = fixture("LOADED_MARKER=yes\n");
    const r = run({ secretsFile: f });
    expect(r.status).toBe(0);
    expect(r.gateEnv?.LOADED_MARKER).toBeUndefined();
    expect(r.serverEnv?.LOADED_MARKER).toBe("yes");
    expect(r.stdout.indexOf("MARK:abi-gate")).toBeLessThan(r.stdout.indexOf("MARK:server"));
  });
});

describe("fail-closed：文件存在但不可用 → exit 78，且服务器绝不启动", () => {
  const expectFailClosed = (r: Run) => {
    expect(r.status).toBe(78);
    expect(r.serverEnv).toBeUndefined();
    expect(r.stderr).toMatch(/FATAL/);
  };

  it("非 KEY=VALUE 的垃圾行", () => {
    expectFailClosed(run({ secretsFile: fixture("GOOD=1\nthis is not an assignment\n") }));
  });

  it("非法变量名（数字开头 / 含空格 / 含连字符）", () => {
    expectFailClosed(run({ secretsFile: fixture("1BAD=x\n") }));
    expectFailClosed(run({ secretsFile: fixture("BAD NAME=x\n") }));
    expectFailClosed(run({ secretsFile: fixture("BAD-NAME=x\n") }));
    expectFailClosed(run({ secretsFile: fixture("=novalue\n") }));
  });

  it("命令替换 $(...) —— 拒绝且副作用绝不发生", () => {
    const marker = join(tmp, "pwned-cmdsub");
    const r = run({ secretsFile: fixture(`EVIL=$(touch ${marker})\n`) });
    expectFailClosed(r);
    expect(existsSync(marker)).toBe(false);
  });

  it("反引号替换 —— 拒绝且副作用绝不发生", () => {
    const marker = join(tmp, "pwned-backtick");
    const r = run({ secretsFile: fixture(`EVIL=\`touch ${marker}\`\n`) });
    expectFailClosed(r);
    expect(existsSync(marker)).toBe(false);
  });

  it("未加引号值里的分号命令注入 —— 拒绝且副作用绝不发生", () => {
    const marker = join(tmp, "pwned-semicolon");
    const r = run({ secretsFile: fixture(`EVIL=x; touch ${marker}\n`) });
    expectFailClosed(r);
    expect(existsSync(marker)).toBe(false);
  });

  it("未加引号值里的其它 shell 元字符（空格/管道/重定向/后台/子 shell）", () => {
    for (const v of ["a b", "a|b", "a>b", "a<b", "a&b", "a(b)", "a'b", 'a"b']) {
      expectFailClosed(run({ secretsFile: fixture(`EVIL=${v}\n`) }));
    }
  });

  it("参数展开 ${...} / $VAR 也被拒绝（值必须是字面量）", () => {
    expectFailClosed(run({ secretsFile: fixture("EVIL=${HOME}\n") }));
    expectFailClosed(run({ secretsFile: fixture("EVIL=$HOME\n") }));
  });

  it("引号不闭合", () => {
    expectFailClosed(run({ secretsFile: fixture('EVIL="abc\n') }));
    expectFailClosed(run({ secretsFile: fixture("EVIL='abc\n") }));
    expectFailClosed(run({ secretsFile: fixture('EVIL="ab"c"\n') }));
  });

  it("反斜杠转义（含续行）", () => {
    expectFailClosed(run({ secretsFile: fixture("EVIL=a\\\nB=2\n") }));
  });

  it("CRLF 行尾 —— 拒绝（否则每个值都会悄悄带上 \\r）", () => {
    expectFailClosed(run({ secretsFile: fixture("A=1\r\nB=2\r\n") }));
  });

  it("劫持进程启动方式的变量名（NODE_OPTIONS/LD_PRELOAD/PATH/IFS/ENV/BASH_ENV）", () => {
    for (const n of ["NODE_OPTIONS", "LD_PRELOAD", "LD_LIBRARY_PATH", "PATH", "IFS", "ENV", "BASH_ENV"]) {
      expectFailClosed(run({ secretsFile: fixture(`${n}=x\n`) }));
    }
  });

  // codex round-1 P2：dash 对某些名字有特殊语义（OPTIND=abc → "Illegal number"，
  // 进程以 2 退出且没有 FATAL 行），会让"失败必然是 78"的契约变成假话。
  // 这些名字属于 shell 自身，不是应用密钥 —— 一律在校验期拒绝。
  it("shell 自用的保留名 → 78（而不是 shell 自己以别的码崩掉）", () => {
    for (const n of ["OPTIND", "OPTARG", "PPID", "PWD", "OLDPWD", "LINENO", "RANDOM", "SECONDS", "CDPATH", "PS1", "PS2", "PS4"]) {
      expectFailClosed(run({ secretsFile: fixture(`${n}=abc\n`) }));
    }
  });

  // codex round-2 P1：`read` 无法表示 NUL —— dash 把 A=a\0b 读成 "ab"，bash 读成 "a"。
  // 该行会顺利通过校验并被 export，服务器带着**被悄悄截断的密钥**启动。
  // 二进制/含 NUL 的文件 = 损坏的文件，必须 78。
  it("含 NUL 字节的文件（损坏/二进制）→ 78，绝不带着被截断的密钥启动", () => {
    const p = join(tmp, `secrets-nul-${seq++}.env`);
    writeFileSync(p, Buffer.concat([Buffer.from("BACKEND_API_KEY=a"), Buffer.from([0]), Buffer.from("b\n")]));
    chmodSync(p, 0o600);
    const r = run({ secretsFile: p });
    expect(r.status).toBe(78);
    expect(r.serverEnv).toBeUndefined();
    expect(r.stderr).toMatch(/FATAL/);
  });

  // codex round-2 P2：bash 的只读变量（SHELLOPTS/UID/EUID…）会让 bash 在
  // `|| fatal_config` 生效之前就以自身状态码终止 —— 没有 FATAL 行、退出码不是 78。
  // 容器里 /bin/sh 是 dash，但脚本声明的是 /bin/sh 契约，按可移植处理。
  // codex round-3 P3：只跑 /bin/sh 并不能证明"bash 下也一致"（Linux CI 上 /bin/sh 是 dash）。
  // 这里在 /bin/sh 之外**显式**再跑一遍 bash（存在时），两种 shell 都必须 78。
  it("bash 只读/特殊变量名 → 78（在 /bin/sh 与 bash 下各验一遍）", () => {
    const shells = ["/bin/sh", ...(existsSync("/bin/bash") ? ["/bin/bash"] : [])];
    for (const shell of shells) {
      for (const n of ["SHELLOPTS", "BASHOPTS", "UID", "EUID", "GROUPS", "FUNCNAME", "BASH_VERSION", "BASH_SOURCE"]) {
        expectFailClosed(run({ secretsFile: fixture(`${n}=x\n`), shell }));
      }
    }
  });

  // codex round-3 P1：NUL 预检与解析循环各开一次**路径**，两次之间换掉符号链接的
  // 指向就能让预检看到干净文件、解析读到含 NUL 的文件。密钥文件必须是普通文件，
  // 不接受符号链接 —— 我们的 compose 是对普通文件的 bind mount，这不损失任何功能。
  it("SECRETS_ENV_FILE 是符号链接 → 78（消除「预检看 A、解析读 B」的重指向变体）", () => {
    const target = fixture("A=1\n");
    const link = join(tmp, `secrets-link-${seq++}.env`);
    symlinkSync(target, link);
    expectFailClosed(run({ secretsFile: link }));
  });

  it("悬空符号链接 → 78（挂载坏掉必须响，不能被当成「文件不存在」静默跳过）", () => {
    const link = join(tmp, `secrets-dangling-${seq++}.env`);
    symlinkSync(join(tmp, "no-such-target"), link);
    const r = run({ secretsFile: link });
    expect(r.status).toBe(78);
    expect(r.serverEnv).toBeUndefined();
  });

  it("路径指向目录而非普通文件", () => {
    const d = join(tmp, "a-directory");
    mkdirSync(d, { recursive: true });
    expectFailClosed(run({ secretsFile: d }));
  });

  it("文件不可读（挂载/属主配错）→ 78，而不是静默按缺失处理", () => {
    if (typeof process.getuid === "function" && process.getuid() === 0) return; // root 无视权限位
    expectFailClosed(run({ secretsFile: fixture("A=1\n", 0o000) }));
  });

  it("错误信息绝不回显任何密钥值", () => {
    const r = run({ secretsFile: fixture("BACKEND_API_KEY=s3cr3t-value-xyz\nbroken line here\n") });
    expect(r.status).toBe(78);
    expect(`${r.stdout}${r.stderr}`).not.toContain("s3cr3t-value-xyz");
  });

  it("任一行非法 → 整个文件都不加载（不带半套配置起服务）", () => {
    const r = run({ secretsFile: fixture("FIRST_OK=1\nSECOND_BROKEN\nTHIRD_OK=3\n") });
    expect(r.status).toBe(78);
    expect(r.serverEnv).toBeUndefined();
  });
});

describe("入口脚本静态契约", () => {
  const src = readFileSync(entrypoint, "utf8");
  // 结构性断言只看**代码**，不看注释（注释里会引用 source/eval 等词来解释为何不用它们）。
  const code = src
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

  it("默认路径为 /run/secrets/backend.env，且可用 SECRETS_ENV_FILE 覆盖", () => {
    expect(src).toContain("/run/secrets/backend.env");
    expect(src).toContain("SECRETS_ENV_FILE");
  });

  it("加载发生在 abi 门禁之后、exec 服务器之前（门禁不依赖密钥）", () => {
    const gate = code.indexOf("node --import tsx scripts/abi-gate.ts");
    const load = code.indexOf('export "$name=$value"');
    const server = code.indexOf("exec node --import tsx src/index.ts");
    expect(gate).toBeGreaterThanOrEqual(0);
    expect(load).toBeGreaterThan(gate);
    expect(server).toBeGreaterThan(load);
  });

  // codex round-1 P1（TOCTOU）：先校验、再 `. file` 会开两次文件——攻击者可在两次
  // 打开之间把内容/符号链接换掉，让良性内容通过校验、恶意内容被执行。
  // 结构性修复：**从不** source/eval 文件内容，且只打开一次。
  it("绝不 source / eval 密钥文件内容（消灭 TOCTOU 与执行面）", () => {
    expect(code).not.toMatch(/^\s*\.\s+["$]/m); // 无 `. "$f"` / `. $f`
    expect(code).not.toMatch(/\bsource\s+["$]/);
    expect(code).not.toMatch(/\beval\b/);
  });

  it("解析只发生一次（唯一的 done < 文件 循环；另一次读取仅为不解析的 NUL 预检）", () => {
    expect(code.match(/done\s*<\s*"\$f"/g) ?? []).toHaveLength(1);
    // 全部对该文件的读取：解析循环 + NUL 预检，共 2 处，别的都不允许。
    expect(code.match(/<\s*"\$f"/g) ?? []).toHaveLength(2);
    expect(code).toMatch(/tr[^\n]*000[^\n]*<\s*"\$f"/); // 预检只数字节，不解析内容
  });

  it("启动路径不从网络拉取任何东西", () => {
    expect(code).not.toMatch(/npx |npm install|curl |wget /);
  });
});
