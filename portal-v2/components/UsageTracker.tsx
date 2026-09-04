"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isTrackablePage } from "@/lib/activity";

let lastRecordedPath: string | null = null;

export default function UsageTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || pathname === lastRecordedPath) return;
    if (!isTrackablePage(pathname)) return;
    lastRecordedPath = pathname;
    void fetch("/api/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ route: pathname }),
      credentials: "same-origin",
      keepalive: true,
    }).catch(() => {});
  }, [pathname]);

  return null;
}
