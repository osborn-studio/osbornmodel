# OsbornModel · 验证门禁

## 固定运行时

Portal、Research API 和 GitHub Actions 都使用精确 Node `22.23.1`。CI 不允许
`22.x` 或其它 minor-floating 写法。

## Portal

```bash
cd portal-v2
npm ci
npm run lint
npm test
npm run build
npm audit --audit-level=high
```

门禁覆盖 ESLint flat config、Vitest 回归、Next production build、包锁一致性和
依赖漏洞。需要浏览器交互的改动另跑 `npm run test:e2e`，并分别检查桌面与移动宽度。

## Research API

```bash
cd research-backend
npm ci
npm run build
npm test
npm audit --audit-level=high
docker build -t osbornmodel-research-backend .
```

后台门禁还验证镜像以非 root 用户运行、精确 Node ABI、只读/挂载数据路径契约、
生产 provider fail-closed、队列恢复与在线备份/恢复。

## 生产验证

- `ci.yml`：Portal lint/test/build/audit 与 production smoke
- `research-backend-ci.yml`：后台测试、镜像和契约门禁
- `rm2-availability.yml`：每 5 分钟公网 `/ready` 与 incident 生命周期
- `rm2-synthetic-proof.yml`：无付费模型调用的深度业务检查、泄漏门禁与证据产物

生产入口只有 Vercel `osbornmodel.com` 与 Tencent Cloud
`research-api.osbornmodel.com`。EdgeOne、Mac mini 和 quick tunnel 不属于当前验收路径。
