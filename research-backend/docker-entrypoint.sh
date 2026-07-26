#!/bin/sh
# RM-2 Task 4/6：容器入口 —— abi/startup 门禁先于服务器（plan §8 Step 2），
# 其后从**只读挂载的文件**加载运行时密钥（plan §8 Step 3）。
#
# 为什么从文件加载：唯一的替代方案 `docker run --env-file` / compose `environment:`
# 会把每一个密钥值写进 /var/lib/docker/containers/<id>/config.v2.json —— 那在
# Lighthouse 上位于**未加密的系统盘**。入口自己读文件后，docker 元数据里
# 一个密钥值都不会出现（挂载路径会出现，值不会）。
#
# 顺序（已论证）：abi 门禁 → 加载密钥 → exec 服务器。
#   scripts/abi-gate.ts 只 import src/abi-check（node/ABI 版本 + better-sqlite3 可实载），
#   不读任何配置，因此**不需要**密钥。把门禁放在加载之前，运行时不匹配的容器会在
#   凭据被读进任何进程内存之前就死掉，同时保持 RM-1「门禁先于一切」的既有契约。
#
# 优先级（已论证）：**文件覆盖进程环境（file-wins）**。
#   密钥文件是本次部署的权威来源；若进程环境（compose/`docker run -e`/镜像 ENV）
#   能悄悄压过它，恰恰复活了我们要消灭的失败模式——一个躺在 docker 元数据里的值
#   静默地赢过加密卷上的值。file-wins 也正是 `set -a; . file; set +a` 的天然语义，
#   不需要任何"保留既有值"的花活。文件里**没有**的变量原样保留
#   （镜像 ENV 的 NODE_ENV/PORT/DATA_ROOT 等照常生效）。
#
# 失败模型：文件缺失 → 静默跳过（本机/CI 完全不受影响）。文件存在但不可读、
#   不是普通文件、或任一行不合法 → 一行 FATAL + exit 78（EX_CONFIG），
#   服务器**绝不**被 exec（不带半套配置对外服务）。
#
# 无网络、无工具下载：tsx 为 npm ci 装入的本地依赖，经 node --import 装载。
# exec 使服务器成为 PID 1，SIGTERM 直达 src/shutdown.ts 的优雅停机处理器。
set -eu

# ---------------------------------------------------------------------------
# 1) abi/startup 门禁（不依赖密钥，故先跑）
# ---------------------------------------------------------------------------
node --import tsx scripts/abi-gate.ts

# ---------------------------------------------------------------------------
# 2) 加载挂载的密钥文件
# ---------------------------------------------------------------------------
SECRETS_ENV_FILE="${SECRETS_ENV_FILE:-/run/secrets/backend.env}"
CR="$(printf '\r')"

fatal_config() {
  # 只报行号与原因，绝不回显值（甚至不回显整行）。
  echo "FATAL[entrypoint] $1" >&2
  exit 78
}

load_secrets_env_file() {
  f="$1"

  [ -f "$f" ] || fatal_config "密钥文件 $f 存在但不是普通文件（目录？设备？）—— 拒绝启动"
  [ -r "$f" ] || fatal_config "密钥文件 $f 不可读 —— 检查宿主属主/权限（应为 root:1000 0640）"

  # --- 先校验、再 source ---------------------------------------------------
  # source 会**执行** shell 语法，所以在 `.` 之前逐行做严格白名单校验：
  # 只允许 空行 / # 注释 / NAME=VALUE。任一行不合法 → 整个文件不加载。
  # 这把「注入」面收敛到零：能执行代码的构造（$、反引号，以及未加引号值里的
  # 空白与 ; & | < > ( ) ' " \）在 source 之前就已被拒绝。
  n=0
  count=0
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))

    # CR：CRLF 文件会让每个值都悄悄带上 \r —— 显式拒绝，别 debug 三小时。
    case "$line" in
      *"$CR"*) fatal_config "密钥文件 $f 第 $n 行含 CR（CRLF 行尾）—— 请转为 LF" ;;
    esac

    # 去掉行首空白后再判断空行/注释（校验用，source 的是原文件）。
    trimmed="$line"
    while :; do
      case "$trimmed" in
        " "*) trimmed="${trimmed# }" ;;
        "	"*) trimmed="${trimmed#	}" ;;
        *) break ;;
      esac
    done
    case "$trimmed" in
      "" | "#"*) continue ;;
    esac

    name="${trimmed%%=*}"
    [ "$name" != "$trimmed" ] || fatal_config "密钥文件 $f 第 $n 行不是 NAME=VALUE 形式 —— 拒绝启动"
    [ -n "$name" ] || fatal_config "密钥文件 $f 第 $n 行变量名为空 —— 拒绝启动"
    case "$name" in
      [0-9]*) fatal_config "密钥文件 $f 第 $n 行变量名以数字开头 —— 拒绝启动" ;;
    esac
    if [ -n "$(printf '%s' "$name" | tr -d 'A-Za-z0-9_')" ]; then
      fatal_config "密钥文件 $f 第 $n 行变量名含非法字符（只允许 [A-Za-z0-9_]）—— 拒绝启动"
    fi
    # 改变进程**启动方式**（而非配置应用）的变量名一律拒绝：它们是代码执行原语，
    # 不是密钥。密钥文件不该有权决定 node 加载什么、从哪找可执行文件。
    case "$name" in
      PATH | IFS | ENV | BASH_ENV | SHELL | NODE_OPTIONS | LD_PRELOAD | LD_LIBRARY_PATH | LD_AUDIT)
        fatal_config "密钥文件 $f 第 $n 行试图设置进程启动变量 $name —— 拒绝启动"
        ;;
    esac

    value="${trimmed#*=}"

    # 展开/替换构造在任何引号形态下都可能执行 → 一律拒绝（值必须是字面量）。
    case "$value" in
      *'$'* | *'`'* | *'\'*)
        fatal_config "密钥文件 $f 第 $n 行的值含 \$ / 反引号 / 反斜杠（展开或转义构造）—— 拒绝启动"
        ;;
    esac

    case "$value" in
      '"'*)
        # 双引号：必须闭合，且内部不得再有 "
        [ "${#value}" -ge 2 ] || fatal_config "密钥文件 $f 第 $n 行双引号未闭合 —— 拒绝启动"
        inner="${value#\"}"
        case "$inner" in
          *'"') inner="${inner%\"}" ;;
          *) fatal_config "密钥文件 $f 第 $n 行双引号未闭合 —— 拒绝启动" ;;
        esac
        case "$inner" in
          *'"'*) fatal_config "密钥文件 $f 第 $n 行双引号内含额外的双引号 —— 拒绝启动" ;;
        esac
        ;;
      "'"*)
        [ "${#value}" -ge 2 ] || fatal_config "密钥文件 $f 第 $n 行单引号未闭合 —— 拒绝启动"
        inner="${value#\'}"
        case "$inner" in
          *"'") inner="${inner%\'}" ;;
          *) fatal_config "密钥文件 $f 第 $n 行单引号未闭合 —— 拒绝启动" ;;
        esac
        case "$inner" in
          *"'"*) fatal_config "密钥文件 $f 第 $n 行单引号内含额外的单引号 —— 拒绝启动" ;;
        esac
        ;;
      *)
        # 未加引号：赋值右侧不做分词/路径展开，故只有下列元字符能改变解析
        # （空白会终止赋值词，其后的词就成了**命令**）。全部拒绝。
        case "$value" in
          *" "* | *"	"* | *";"* | *"&"* | *"|"* | *"<"* | *">"* | *"("* | *")"* | *"'"* | *'"'*)
            fatal_config "密钥文件 $f 第 $n 行未加引号的值含 shell 元字符（请加引号）—— 拒绝启动"
            ;;
        esac
        ;;
    esac

    count=$((count + 1))
  done < "$f"

  # 校验通过 → 才真正 source。set -a 使所有赋值自动导出给 exec 出来的服务器进程。
  set -a
  # shellcheck disable=SC1090
  . "$SECRETS_ENV_FILE"
  set +a

  echo "[entrypoint] 已从 $f 加载 $count 个变量（值不打印）" >&2
}

if [ -e "$SECRETS_ENV_FILE" ] || [ -L "$SECRETS_ENV_FILE" ]; then
  load_secrets_env_file "$SECRETS_ENV_FILE"
fi

# ---------------------------------------------------------------------------
# 3) 起服务
# ---------------------------------------------------------------------------
exec node --import tsx src/index.ts
