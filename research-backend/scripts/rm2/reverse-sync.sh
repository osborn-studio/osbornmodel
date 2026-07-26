#!/usr/bin/env bash
# RM-2 反向数据同步:云端(权威)→ Mac(旧生产)。
#
# 为什么存在:C0 割接后云端持续接受写入,而 Mac 的 SQLite 停在割接前快照。
# 因此 Mac 是 **stale cold standby**,不是热备。直接把 Vercel 指回 Mac 会
# 静默丢弃割接后的全部数据。回滚契约(账本 rm2-CORRECTION-...)规定:
#   (a) 只读应急恢复,或
#   (b) 先做本脚本的反向同步 + 四项校验,才允许完整切回。
# 本脚本实现 (b) 的数据侧。
#
# 安全设计:
#   * 备份走 SQLite 在线备份 API(sqlite3 .backup),绝不 cp 主库文件 ——
#     数据可能大量驻留 WAL,cp 会得到残缺甚至空库(C0 演练已实证)。
#   * 默认 **不安装**。只产出已校验的副本 + 报告;安装需显式 --install。
#   * --install 前会把 Mac 现有库改名留存,绝不覆盖唯一好副本。
#   * 任一校验不通过即非零退出,绝不静默安装。
#   * 不打印任何数据库内容,只输出计数与摘要。
#
# 用法:
#   reverse-sync.sh [--host z1ze] [--remote-db PATH] [--local-db PATH]
#                   [--workdir DIR] [--install] [--keep]
set -euo pipefail

HOST="z1ze"
REMOTE_DB="/var/lib/osbornmodel/data/research.db"
LOCAL_DB="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/data/research.db"
WORKDIR="/Volumes/AIMATE_WORK/osborn-runtime/reverse-sync"
INSTALL=0
KEEP=0

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --remote-db) REMOTE_DB="$2"; shift 2 ;;
    --local-db) LOCAL_DB="$2"; shift 2 ;;
    --workdir) WORKDIR="$2"; shift 2 ;;
    --install) INSTALL=1; shift ;;
    --keep) KEEP=1; shift ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256 | cut -d' ' -f1; else sha256sum | cut -d' ' -f1; fi; }

# 版本无关的逻辑摘要:逐个用户数据表、按 rowid 排序、固定分隔符导出后哈希。
# 刻意不用 `.dump` —— 其文本格式可能随 sqlite3 版本变化,跨机比对会假阴性。
# 刻意排除 FTS 影子表(派生数据),FTS 完整性另行单独校验。
LOGICAL_SQL='
.mode list
.separator "\x1f"
.headers off
'

logical_digest_local() {
  local db="$1"
  {
    for t in $(sqlite3 "$db" "select name from sqlite_master where type='table' and name not like 'sqlite_%' and name not like '%_fts%' order by name"); do
      printf 'T:%s\n' "$t"
      sqlite3 -noheader -separator $'\x1f' "$db" "select * from \"$t\" order by rowid"
    done
  } | sha
}

schema_digest_local() {
  sqlite3 "$1" "select type||':'||name from sqlite_master order by type,name;" | sha
}

counts_local() {
  sqlite3 "$1" "select (select count(*) from jobs)||'/'||(select count(*) from sections)||'/'||(select count(*) from reports)||'/'||(select count(*) from corpus_docs);"
}

remote() { ssh "$HOST" "$@"; }

echo "=== RM-2 反向同步:云端($HOST:$REMOTE_DB)→ 本地($LOCAL_DB)"
echo "--- 模式: $([ $INSTALL -eq 1 ] && echo '校验并安装' || echo '仅校验(不安装)')"
mkdir -p "$WORKDIR"; chmod 700 "$WORKDIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
STAGED="$WORKDIR/cloud-${STAMP}.db"

# ── 1. 云端在线备份(容器可持续写入,备份仍一致)
echo "[1/6] 云端在线备份(sqlite3 .backup,非文件拷贝)"
REMOTE_TMP="/var/lib/osbornmodel/reverse-sync-${STAMP}.db"
remote "mkdir -p \$(dirname $REMOTE_TMP) && sqlite3 '$REMOTE_DB' \".backup '$REMOTE_TMP'\"" >/dev/null
REMOTE_SHA=$(remote "sha256sum '$REMOTE_TMP' | cut -d' ' -f1")
echo "     远端备份 sha256: ${REMOTE_SHA:0:24}…"

# ── 2. 云端侧四项指标(与本地同一公式)
echo "[2/6] 云端侧校验指标"
R_INTEG=$(remote "sqlite3 '$REMOTE_TMP' 'PRAGMA integrity_check;' | head -1")
R_COUNTS=$(remote "sqlite3 '$REMOTE_TMP' \"select (select count(*) from jobs)||'/'||(select count(*) from sections)||'/'||(select count(*) from reports)||'/'||(select count(*) from corpus_docs);\"")
R_SCHEMA=$(remote "sqlite3 '$REMOTE_TMP' \"select type||':'||name from sqlite_master order by type,name;\" | sha256sum | cut -d' ' -f1")
R_LOGICAL=$(remote "for t in \$(sqlite3 '$REMOTE_TMP' \"select name from sqlite_master where type='table' and name not like 'sqlite_%' and name not like '%_fts%' order by name\"); do printf 'T:%s\n' \"\$t\"; sqlite3 -noheader -separator \$'\x1f' '$REMOTE_TMP' \"select * from \\\"\$t\\\" order by rowid\"; done | sha256sum | cut -d' ' -f1")
R_FTS=$(remote "sqlite3 '$REMOTE_TMP' \"select count(*) from sqlite_master where name like 'corpus_fts%';\"")
echo "     integrity=$R_INTEG  行数(j/s/r/c)=$R_COUNTS"
echo "     schema=${R_SCHEMA:0:16}  逻辑=${R_LOGICAL:0:32}  FTS对象=$R_FTS"

# ── 3. 传输(值经 stdin,不进 argv)
echo "[3/6] 传输到本地"
remote "cat '$REMOTE_TMP'" > "$STAGED"
LOCAL_SHA=$(sha < "$STAGED")
if [ "$REMOTE_SHA" != "$LOCAL_SHA" ]; then
  echo "  ❌ 传输校验失败:两端 sha256 不一致" >&2; exit 1
fi
echo "     ✅ 传输完整(sha256 一致),$(wc -c < "$STAGED") bytes"
[ $KEEP -eq 1 ] || remote "rm -f '$REMOTE_TMP'"

# ── 4. 本地侧四项指标
echo "[4/6] 本地侧校验指标"
L_INTEG=$(sqlite3 "$STAGED" "PRAGMA integrity_check;" | head -1)
L_COUNTS=$(counts_local "$STAGED")
L_SCHEMA=$(schema_digest_local "$STAGED")
L_LOGICAL=$(logical_digest_local "$STAGED")
L_FTS=$(sqlite3 "$STAGED" "select count(*) from sqlite_master where name like 'corpus_fts%';")
echo "     integrity=$L_INTEG  行数(j/s/r/c)=$L_COUNTS"
echo "     schema=${L_SCHEMA:0:16}  逻辑=${L_LOGICAL:0:32}  FTS对象=$L_FTS"

# ── 5. 四项比对(全部必须一致)
echo "[5/6] 跨机四项比对"
FAIL=0
chk() { if [ "$2" = "$3" ]; then echo "     ✅ $1 一致"; else echo "     ❌ $1 不一致: 云端=$2 本地=$3"; FAIL=1; fi; }
[ "$L_INTEG" = "ok" ] && echo "     ✅ 本地 integrity=ok" || { echo "     ❌ 本地 integrity=$L_INTEG"; FAIL=1; }
[ "$R_INTEG" = "ok" ] && echo "     ✅ 云端 integrity=ok" || { echo "     ❌ 云端 integrity=$R_INTEG"; FAIL=1; }
chk "行数"     "$R_COUNTS"  "$L_COUNTS"
chk "schema"   "$R_SCHEMA"  "$L_SCHEMA"
chk "逻辑摘要" "$R_LOGICAL" "$L_LOGICAL"
chk "FTS对象"  "$R_FTS"     "$L_FTS"
if [ $FAIL -ne 0 ]; then
  echo "  ❌ 校验未通过 —— 已保留副本 $STAGED,不予安装" >&2; exit 1
fi

# ── 6. 安装(需显式 --install)
echo "[6/6] 安装"
if [ $INSTALL -eq 0 ]; then
  echo "     未指定 --install:仅产出已校验副本"
  echo "     副本: $STAGED"
  echo
  echo "  若要真正回滚到 Mac,请依次:"
  echo "    1) 确认云端已停止接受新写入(否则会再次产生分叉)"
  echo "    2) 重跑本脚本并加 --install"
  echo "    3) launchctl bootstrap gui/\$(id -u) ~/Library/LaunchAgents/com.refundai.backend.plist"
  echo "    4) 恢复 Vercel 原子配置对(URL + KEY 一起,单次部署)"
  exit 0
fi

if [ -f "$LOCAL_DB" ]; then
  BAK="${LOCAL_DB}.pre-reverse-sync-${STAMP}"
  mv "$LOCAL_DB" "$BAK"
  echo "     原库已留存: $(basename "$BAK")"
fi
rm -f "${LOCAL_DB}-wal" "${LOCAL_DB}-shm"
cp "$STAGED" "$LOCAL_DB"
INST_COUNTS=$(counts_local "$LOCAL_DB")
INST_INTEG=$(sqlite3 "$LOCAL_DB" "PRAGMA integrity_check;" | head -1)
echo "     ✅ 已安装:integrity=$INST_INTEG 行数=$INST_COUNTS"
[ "$INST_COUNTS" = "$R_COUNTS" ] || { echo "  ❌ 安装后行数与云端不符" >&2; exit 1; }
echo
echo "  ⚠️ 数据已就位,但回滚尚未完成。还需:"
echo "    1) launchctl bootstrap gui/\$(id -u) ~/Library/LaunchAgents/com.refundai.backend.plist"
echo "    2) 启动隧道并取得当前 URL(URL 会轮换,必须现查)"
echo "    3) 恢复 Vercel 原子配置对(RESEARCH_BACKEND_URL + BACKEND_API_KEY 一起,单次部署)"
echo "    4) ⚠️ 切勿重新启用 com.refundai.health —— 它会在隧道 URL 轮换时改写 Vercel 并重部署"
