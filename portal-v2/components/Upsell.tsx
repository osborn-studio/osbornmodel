export function Upsell({ tier }: { need: string; tier: string }) {
  return (
    <main style={{ maxWidth: 480, margin: "12vh auto", textAlign: "center", fontFamily: "system-ui" }}>
      <h2>该模型需要更高套餐</h2>
      <p>当前套餐：{tier}。升级到 Pro 解锁全部模型。</p>
      <a href="/account">前往账户 →</a>
    </main>
  );
}
