import type { Metadata } from "next";
import { EnvironmentGate } from "@/components/environment-gate";
import { ProjectList } from "@/features/projects/project-list";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return (
    <EnvironmentGate>
      <ProjectList />
    </EnvironmentGate>
  );
}
