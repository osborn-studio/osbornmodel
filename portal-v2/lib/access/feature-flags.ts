// 访问系统功能开关。
//
// ACCESS_ADMIN_ENABLED（owner pre-merge review item 7，fail-closed）：
// RA-3 的 admin 变更端点（approve/reject/grant/revoke）与 Owner 数据查阅端点，在真实生产环境
// 必须【默认不可用】，直到 RA-5 provisioning + 0006 事务硬化（RPC + append-only 触发器）+ owner GA
// 全部落地后，才由部署方显式开启。缺省/缺失 ⇒ 关闭；仅 "1"/"true"（忽略大小写、trim 后）视为开启。
export function accessAdminEnabled(): boolean {
  const v = (process.env.ACCESS_ADMIN_ENABLED ?? "").trim().toLowerCase();
  return v === "1" || v === "true";
}

// 内测默认密码（owner 决策 2026-07-12）：任意邮箱可用它【首次登录即开户】（login 路由的
// first-login provisioning），注册表单留空密码亦用之。已登录过的账号不受影响。
export const DEFAULT_PASSWORD = "12345678";
