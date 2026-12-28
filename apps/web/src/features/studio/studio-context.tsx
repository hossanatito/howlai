"use client";

import { createContext, useContext } from "react";
import { useStore } from "zustand";
import type { StudioState, StudioStore } from "./studio-store";

export const StudioContext = createContext<StudioStore | null>(null);

/** Reads from the studio that is open. */
export function useStudio<T>(select: (state: StudioState) => T): T {
  const store = useContext(StudioContext);
  if (!store) throw new Error("useStudio only works inside a studio");
  return useStore(store, select);
}
