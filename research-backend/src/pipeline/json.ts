/** 从模型输出中宽容地提取第一个 JSON 对象（容忍前后缀文字与 ```json 围栏）。 */
export function parseJsonLoose<T = unknown>(text: string): T | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}
