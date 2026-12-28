import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { completeProject, type Project } from "./project";

interface Schema extends DBSchema {
  projects: { key: string; value: Project };
}

export interface ProjectRepository {
  /** The most recently changed project comes first. */
  list(): Promise<Project[]>;
  get(id: string): Promise<Project | null>;
  save(project: Project): Promise<void>;
  remove(id: string): Promise<void>;
}

/** Keeps projects in the browser's database. */
export function openProjectRepository(): ProjectRepository {
  let opening: Promise<IDBPDatabase<Schema>> | null = null;
  const database = () =>
    (opening ??= openDB<Schema>("howlsai", 1, {
      upgrade: (db) => {
        db.createObjectStore("projects", { keyPath: "id" });
      },
      terminated: () => {
        opening = null;
      },
    }));

  return {
    list: async () => {
      const projects = await (await database()).getAll("projects");
      return projects.map(completeProject).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    get: async (id) => {
      const project = await (await database()).get("projects", id);
      return project ? completeProject(project) : null;
    },
    save: async (project) => {
      await (await database()).put("projects", project);
    },
    remove: async (id) => {
      await (await database()).delete("projects", id);
    },
  };
}
