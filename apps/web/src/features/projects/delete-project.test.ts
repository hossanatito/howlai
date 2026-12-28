import { expect, it, vi } from "vitest";
import { createFakes, asset } from "../studio/fakes";
import { deleteProject } from "./delete-project";
import { createProject } from "./project";

const project = { ...createProject(0), vocal: asset("vocal") };

it("deletes the project before its audio, so that a project never points at nothing", async () => {
  const { deps, engine, saved } = createFakes();
  saved.set(project.id, project);
  const release = vi.fn();
  deps.lockProject.mockResolvedValue(release);
  engine.deleteAssets.mockImplementation(() => {
    expect(saved.size).toBe(0);
    return Promise.resolve();
  });
  await deleteProject(deps, project);
  expect(engine.deleteAssets).toHaveBeenCalledWith(["vocal"]);
  expect(engine.deleteExports).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
});

it("leaves a project alone that is open in another tab", async () => {
  const { deps, engine, saved } = createFakes();
  saved.set(project.id, project);
  deps.lockProject.mockResolvedValue(null);
  await expect(deleteProject(deps, project)).rejects.toMatchObject({ code: "asset-busy" });
  expect(saved.size).toBe(1);
  expect(engine.deleteAssets).not.toHaveBeenCalled();
});
