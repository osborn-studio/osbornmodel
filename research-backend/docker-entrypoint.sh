#!/bin/sh
# RM-2 Task 4：容器入口 —— abi/startup 门禁先于服务器（plan §8 Step 2）。
# 无网络、无工具下载：tsx 为 npm ci 装入的本地依赖，经 node --import 装载。
# exec 使服务器成为 PID 1，SIGTERM 直达 src/shutdown.ts 的优雅停机处理器。
set -eu
node --import tsx scripts/abi-gate.ts
exec node --import tsx src/index.ts
