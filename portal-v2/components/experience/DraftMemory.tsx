"use client";
import { createContext, useContext, useState } from "react";
// Tab-lifetime React memory only: no localStorage, cookies, or network writes.
// The authenticated frame owns it; entering an auth page or reloading clears it.
const DraftMemory = createContext<Map<string, unknown> | null>(null);
export function DraftMemoryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [drafts] = useState(() => new Map<string, unknown>());
  return <DraftMemory.Provider value={drafts}>{children}</DraftMemory.Provider>;
}
export const useWorkspaceDrafts = () => useContext(DraftMemory);
