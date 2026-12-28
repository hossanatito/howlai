import { EngineError, type EngineClient } from "@howlsai/engine/web";
import { assetIdsOf, type Project } from "./project";
import type { LockProject } from "./project-lock";
import type { ProjectRepository } from "./project-repository";

interface Deps {
  readonly engine: Pick<EngineClient, "deleteAssets" | "deleteExports">;
  readonly projects: ProjectRepository;
  readonly lockProject: LockProject;
}

/** Deletes a project and its audio, unless it is open in another tab. */
export async function deleteProject(
  { engine, projects, lockProject }: Deps,
  project: Project,
): Promise<void> {
  const unlock = await lockProject(project.id);
  if (!unlock) throw new EngineError("asset-busy");
  try {
    await projects.remove(project.id);
    await engine.deleteAssets(assetIdsOf(project));
    await engine.deleteExports();
  } finally {
    unlock();
  }
}
