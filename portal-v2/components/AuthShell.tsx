import Link from 'next/link';
import type { ReactNode } from 'react';
export default function AuthShell({title,subtitle,children}:{title:string;subtitle?:string;children:ReactNode}) {
 return <main className="auth-page"><div className="auth-content"><Link href="/login" className="app-wordmark"><span className="app-symbol" aria-hidden="true">o<span>m</span></span><span>OSBORN <b>Model</b></span></Link><section className="auth-form-panel"><h1>{title}</h1>{subtitle&&<p>{subtitle}</p>}{children}</section></div></main>;
}
