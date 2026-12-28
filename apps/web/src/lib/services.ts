import { createEngineClient, type EngineClient } from "@howlsai/engine/web";
import {
  openProjectRepository,
  type ProjectRepository,
} from "@/features/projects/project-repository";

interface Services {
  readonly engine: EngineClient;
  readonly projects: ProjectRepository;
}

let services: Services | null = null;

/** The engine and the project database, shared by all pages. Only call this in the browser. */
export function getServices(): Services {
  return (services ??= { engine: createEngineClient(), projects: openProjectRepository() });
}
