/**
 * SHA-256 摘要原语，基于 Web Crypto（`crypto.subtle`）——同时兼容 edge 运行时与
 * Node（Vitest）测试环境，无需 Node `crypto`/`fs`。
 *
 * 与 {@link ./canonical} 一起，供 Increment 1（release 清单摘要）与
 * Increment 2（运行输入/输出哈希）共用。
 */

import { canonicalize } from "./canonical";

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/** 对 UTF-8 字符串或原始字节做 SHA-256，返回小写十六进制串。 */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return toHex(new Uint8Array(digest));
}

/**
 * 对任意 JSON 值做规范化后哈希：`sha256Hex(canonicalize(value))`。
 * 键序无关、非有限值抛错——用于运行输入/输出的内容寻址（Increment 2）。
 * 返回带 `sha256:` 前缀的摘要串。
 */
export async function canonicalDigest(value: unknown): Promise<string> {
  return "sha256:" + (await sha256Hex(canonicalize(value)));
}
