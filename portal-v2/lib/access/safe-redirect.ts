// 防开放重定向：只允许「单斜杠开头的同源相对路径」，其余（协议绝对 http(s)://、协议相对 //host、
// 反斜杠变体 /\host、空、非字符串、非斜杠开头）一律回落默认值。
export function safeReturnTo(to: unknown, fallback = "/"): string {
  if (typeof to !== "string" || to.length === 0) return fallback;
  if (to[0] !== "/") return fallback; // 必须同源相对路径
  if (to[1] === "/" || to[1] === "\\") return fallback; // //host 或 /\host 开放重定向
  return to;
}
