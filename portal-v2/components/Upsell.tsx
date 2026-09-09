import Link from 'next/link';
// Keep the legacy component signature; entitlement is determined by grants, not tier.
export function Upsell(_props:{tier:string}) {
  return <main className="workspace-unavailable"><section><p className="experience-kicker">SKILL PLAYGROUND</p><h1>这项能力需要授权</h1><p>当前账户还没有对应能力的使用权限。请联系管理员开通后再试用。</p><Link href="/account">查看账户 →</Link><Link href="/">浏览其他能力</Link></section></main>;
}
