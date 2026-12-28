"use client";

import { checkEnvironment, type EnvironmentCheck } from "@howlsai/engine/web";
import { useEffect, useState, type ReactNode } from "react";
import { Notice } from "./notice";

/** Shows its children only where the studio can work, so that nobody loses a take to an old browser. */
export function EnvironmentGate({ children }: { children: ReactNode }) {
  const [environment, setEnvironment] = useState<EnvironmentCheck | null>(null);

  useEffect(() => {
    void checkEnvironment().then(setEnvironment);
  }, []);

  if (!environment) return null;
  if (environment.supported) return children;
  return environment.reason === "no-storage" ? (
    <Notice title="This window can't save audio">
      Private windows often block storage. Open HowlsAI in a normal window to record.
    </Notice>
  ) : (
    <Notice title="This browser is too old for the studio">
      Update it, or open HowlsAI in the latest Chrome, Edge, Firefox or Safari.
    </Notice>
  );
}
