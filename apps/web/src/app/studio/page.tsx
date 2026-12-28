import type { Metadata } from "next";
import { Suspense } from "react";
import { EnvironmentGate } from "@/components/environment-gate";
import { StudioRoute } from "@/features/studio/studio-route";

export const metadata: Metadata = { title: "Studio" };

export default function StudioPage() {
  return (
    <Suspense>
      <EnvironmentGate>
        <StudioRoute />
      </EnvironmentGate>
    </Suspense>
  );
}
