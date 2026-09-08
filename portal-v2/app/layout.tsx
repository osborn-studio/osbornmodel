import type { Metadata } from "next";
import { IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";
import "./experience.css";
import AppFrame from "@/components/experience/AppFrame";
import UsageTracker from "@/components/UsageTracker";

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});
export const metadata: Metadata = {
  title: "OSBORN Model · Skill Playground",
  description: "通过表单与分步工作区试用优秀 Skills。从样例开始，修改输入，核对结果。",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" className={`${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <UsageTracker />
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
