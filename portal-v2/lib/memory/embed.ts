// 可选嵌入：配了 EMBEDDING_* 才调用，否则返回 null（FTS-only 降级）。
export async function embed(text: string): Promise<number[] | null> {
  const base = process.env.EMBEDDING_BASE_URL, key = process.env.EMBEDDING_API_KEY, model = process.env.EMBEDDING_MODEL;
  if (!base || !key || !model) return null;
  try {
    const deployed = process.env.NODE_ENV === 'production' || ['production', 'preview'].includes(process.env.VERCEL_ENV ?? '');
    if (deployed && base.replace(/\/$/, '') !== 'https://api.openai.com/v1') return null;
    const res = await fetch(`${base.replace(/\/$/, "")}/embeddings`, {
      method: "POST", redirect: "error", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: text }), signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const d = await res.json(); return d?.data?.[0]?.embedding ?? null;
  } catch { return null; }
}
