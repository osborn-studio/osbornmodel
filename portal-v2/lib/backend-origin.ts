/** Production is served by the managed cloud worker, never a desktop tunnel. */
export const CLOUD_RESEARCH_ORIGIN = "https://research-api.osbornmodel.com";

export function researchBackendOrigin(env: Record<string, string | undefined> = process.env): string {
  const deployed = env.NODE_ENV === "production" || env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview";
  const raw = env.RESEARCH_BACKEND_URL?.trim() || (deployed ? CLOUD_RESEARCH_ORIGIN : "");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("研究服务地址未配置或格式无效"); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) {
    throw new Error("研究服务必须配置为独立的 HTTP(S) origin");
  }
  if (deployed && url.origin !== CLOUD_RESEARCH_ORIGIN) {
    throw new Error("生产研究服务必须使用固定云端地址，禁止桌面服务或临时隧道");
  }
  return url.origin;
}
