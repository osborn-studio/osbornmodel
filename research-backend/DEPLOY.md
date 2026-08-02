# OsbornModel Research API · 部署

Research API 的权威生产位置是 Tencent Cloud Singapore，稳定入口为
`https://research-api.osbornmodel.com`。Mac mini、launchd 和 Cloudflare quick tunnel
均已退出生产路径。

## 生产契约

- Node `22.23.1`，生产镜像以非 root 用户运行。
- `8990` 只绑定回环/容器网络；公网只经独立 HTTPS 反向代理。
- 当前数据库在 `/var/lib/osbornmodel` 持久卷，RM-3B 切换前 SQLite 是唯一权威。
- 环境文件位于受限 secret 路径，不进镜像、Git、日志或 shell history。
- `NODE_ENV=production` 下禁止 mock/none provider，配置错误必须 fail closed。
- 容器有独立 CPU/内存限制和备份路径，不依赖同机其它产品。

## 构建门禁

```bash
npm ci
npm run build
npm test
npm audit --audit-level=high
docker build -t osbornmodel-research-backend .
```

发布通过仓库既有 GitHub Actions 和云主机更新流程完成。不要临时手改容器环境或
把 key 作为命令参数传入。

## 上线自检

```bash
curl -fsS https://research-api.osbornmodel.com/ready
curl -i https://research-api.osbornmodel.com/jobs
```

期望 `/ready` 为 `200`、`ready=true`、`bridgeExpired=false`；无 Bearer 的 `/jobs`
为 `401`。发布后手动触发 `rm2-availability.yml` 和 `rm2-synthetic-proof.yml`。

故障与回滚见 `../docs/runbooks/research-backend-service-status.md`。回滚使用上一已验证
镜像与在线备份/恢复流程；不得重新启用 Mac quick tunnel 作为捷径。
