# RM-2 Task 4（plan §8 Step 2）：封闭生产镜像。
# 基础镜像钉死不可变 digest（node:22.23.1-slim 与 runtime.json 的 22.23.1/ABI 127 完全一致）。
# 工作包 1（RM-4）：从 22.22.1 → 22.23.1（ABI 127 不变；better-sqlite3 预编译产物无需重建），
# 仅 patch 级安全 / 稳定性升级。任何未来变更必须先改 runtime.json，再由容器契约测试逼着这里同步。
# 无 source-time secrets：镜像只带代码 + 锁定依赖 + runtime.json + bridge-expiry.json；
# 一切凭据运行时经环境注入。无启动期工具下载：tsx 是 npm ci 装入的生产依赖。
FROM node:22.23.1-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY tsconfig.json runtime.json bridge-expiry.json ./
COPY src ./src
COPY scripts ./scripts
COPY docker-entrypoint.sh ./
RUN chmod 755 docker-entrypoint.sh

# 可写挂载点：持久卷（Render disk）挂到这里；DATABASE_PATH 必须落在 DATA_ROOT 之内
# （src/db-path-guard.ts 在 NODE_ENV=production 下强制，ADR-RM-003 单写者契约）。
RUN mkdir -p /var/lib/osbornmodel && chown -R node:node /var/lib/osbornmodel

ENV NODE_ENV=production \
    DATA_ROOT=/var/lib/osbornmodel \
    DATABASE_PATH=/var/lib/osbornmodel/research.db \
    PORT=8990

USER node
EXPOSE 8990

# 健康检查打 /ready（就绪 = storage+queue+corpus+providers 全初始化）；slim 镜像无 curl，用 node fetch。
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT||8990}/ready`).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

# 入口：先跑 abi/startup 门禁（scripts/abi-gate.ts），再 exec 服务器（PID 1 = node，SIGTERM 直达优雅停机）。
ENTRYPOINT ["./docker-entrypoint.sh"]
