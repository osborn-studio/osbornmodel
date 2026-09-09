"use client";
import { useEffect } from "react";
// SPA navigation retains input in the authenticated frame's memory. Refreshing,
// closing, or navigating out of the document still needs a native loss warning.
export function useDraftWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty]);
}
