import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { createProject } from "./project";
import { openProjectRepository } from "./project-repository";

const peaks = Float32Array.of(0.1, 0.9);
const vocal = { id: "vocal", channels: 1 as const, frames: 48_000, peaks };

it("stores, lists and removes projects", async () => {
  const projects = openProjectRepository();
  const older = { ...createProject(1_000), name: "Older", vocal };
  const newer = { ...createProject(2_000), name: "Newer" };
  await projects.save(older);
  await projects.save(newer);

  expect(await projects.get(older.id)).toEqual(older);
  expect(await projects.list()).toEqual([newer, older]);

  await projects.save({ ...older, name: "Renamed", updatedAt: 3_000 });
  expect((await projects.list()).map(({ name }) => name)).toEqual(["Renamed", "Newer"]);

  await projects.remove(older.id);
  expect(await projects.get(older.id)).toBeNull();
});
