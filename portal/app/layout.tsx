import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RE-Fund-AI · 房地产承销测算门户",
  description: "登录保护的房地产 UW 模型在线测算门户 · 多模型黑匣子计算引擎",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
