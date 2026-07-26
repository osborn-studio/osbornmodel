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
#   实现上我们保留这套**可观测语义**，但不真的 source：文件内容从不被 shell 执行
#   （见下方 TOCTOU/注入说明），而是逐行解析后 `export "$name=$value"`。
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

  # 符号链接一律拒绝（codex round-3 P1）：NUL 预检与解析循环各自 open 一次路径，
  # 若路径是符号链接，能重指它的人可以让预检看到干净文件、解析读到含 NUL 的文件。
  # 我们的 compose 是对普通文件的 bind mount，禁掉符号链接不损失任何功能。
  # 注意写成 if：`[ -L "$f" ] && fatal` 在测试为假时整条 && 列表返回 1，set -e 会直接杀掉 shell。
  if [ -L "$f" ]; then
    fatal_config "密钥文件 $f 是符号链接 —— 只接受普通文件（请直接 bind mount 该文件）"
  fi
  [ -f "$f" ] || fatal_config "密钥文件 $f 存在但不是普通文件（目录？设备？）—— 拒绝启动"
  [ -r "$f" ] || fatal_config "密钥文件 $f 不可读 —— 检查宿主属主/权限（应为 root:1000 0640）"
  # 已知残余（刻意不做，威胁模型已论证）：
  #   (a) 若权限在上面的测试与下面的 open 之间被改掉，open 失败会让 shell 以自身
  #       状态码退出（非 78、无 FATAL 行）；仍然 fail-closed，服务器绝不被 exec。
  #   (b) 禁掉符号链接后仍剩一种竞态：有人在 NUL 预检与解析之间**原地重写同一个
  #       inode**，可让一个含 NUL 的值蒙混进来（值被截断，不是代码执行——文件内容
  #       在任何路径上都不会被执行）。
  # 两者都要求宿主 root：文件是 LUKS 卷上 root 属主、以只读方式挂进容器，容器自身
  # （uid 1000）根本改不动它。拿到宿主 root 的人可以换镜像、换 compose、换内核，
  # 此时已无信任边界可谈，为此引入 /dev/fd 之类的启动期脆弱性不划算。

  # NUL 预检（codex round-2 P1）：shell 变量无法表示 NUL —— `read` 会把
  # `A=a\0b` 在 dash 下读成 "ab"、在 bash 下读成 "a"，该行照样通过校验并被 export，
  # 服务器就带着**被悄悄截断的密钥**起来了。含 NUL = 损坏/二进制文件 → 直接 78。
  # 这是对同一文件的第二次 open，但它只数字节、不解析、更不执行任何内容，
  # 因此不会重新引入 round-1 的 TOCTOU（那个洞的要害是"校验过的字节"与
  # "被执行的字节"可能不同；现在没有任何字节会被执行）。
  if [ "$(LC_ALL=C tr -dc '\000' < "$f" | wc -c | tr -d ' ')" != "0" ]; then
    fatal_config "密钥文件 $f 含 NUL 字节（二进制/损坏）—— 拒绝启动"
  fi

  # --- 单遍读取：校验 + 导出，绝不 source ----------------------------------
  # 文件内容**从不**交给 shell 执行（无 `.`、无 source、无 eval）；每行自己解析成
  # NAME/VALUE 后用 `export "$name=$value"` 落地——值只是一个字符串参数，不是代码。
  # 只允许 空行 / # 注释 / NAME=VALUE，任一行不合法即 exit 78。
  #
  # codex round-1 P1（TOCTOU）：早先的"先逐行校验、再 `. 文件`"要打开文件两次，
  # 能改写文件（或重指符号链接）的攻击者可以让良性内容通过校验、恶意内容被执行。
  # 这里只打开一次（下面 `done < "$f"` 是唯一的读），校验与落地作用于同一份字节流，
  # 且由于从不执行文件内容，即便换掉文件也不存在可执行面。
  #
  # 半套配置不可观测：某行非法时前面的行可能已经 export 到**本 shell**，但我们随即
  # exit 78、绝不 exec 服务器，那些变量随 shell 一起消失，没有任何进程能看到它们。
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
      # shell 自用的保留名（codex round-1 P2）：dash 对其中一些有特殊语义
      # （如 OPTIND=abc → "Illegal number"，shell 会以 2 而非 78 退出，
      # "失败必然是 78 且必有 FATAL 行"的契约就成了假话）。它们属于 shell，不是密钥。
      OPTIND | OPTARG | PPID | PWD | OLDPWD | LINENO | RANDOM | SECONDS | CDPATH | PS1 | PS2 | PS4)
        fatal_config "密钥文件 $f 第 $n 行试图设置 shell 保留名 $name —— 拒绝启动"
        ;;
      # codex round-2 P2：bash 的只读变量会让 bash 在 `|| fatal_config` 生效之前
      # 就以自身状态码终止（无 FATAL 行、退出码非 78）。容器里 /bin/sh 是 dash，
      # 但脚本声明的是 /bin/sh 契约，这里按可移植处理，两种 shell 下行为一致。
      SHELLOPTS | BASHOPTS | UID | EUID | GROUPS | FUNCNAME | DIRSTACK | PIPESTATUS | BASH_* | HISTFILE)
        fatal_config "密钥文件 $f 第 $n 行试图设置 shell 保留名 $name —— 拒绝启动"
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

    # 去掉成对引号（引号是文件语法，不是值的一部分）。
    case "$value" in
      '"'*) value="${value#\"}"; value="${value%\"}" ;;
      "'"*) value="${value#\'}"; value="${value%\'}" ;;
    esac

    # 落地。name 已被限制为 [A-Za-z0-9_]，value 是被引号保护的单个参数：
    # 这里没有任何 shell 解析发生在文件内容之上（等价于 `set -a; . file` 的
    # **可观测语义**——导出给子进程、后来的赋值覆盖先前的值——但没有执行面）。
    export "$name=$value" || fatal_config "密钥文件 $f 第 $n 行导出失败 —— 拒绝启动"

    count=$((count + 1))
  done < "$f"

  echo "[entrypoint] 已从 $f 加载 $count 个变量（值不打印）" >&2
}

if [ -e "$SECRETS_ENV_FILE" ] || [ -L "$SECRETS_ENV_FILE" ]; then
  load_secrets_env_file "$SECRETS_ENV_FILE"
fi

# ---------------------------------------------------------------------------
# 3) 起服务
# ---------------------------------------------------------------------------
exec node --import tsx src/index.ts
