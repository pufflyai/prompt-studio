import { expect, test } from "bun:test";
import { createMemoryRepoFiles, makeCommandArgs } from "@pstdio/sdk/testing";
import { canvasStorage } from "../canvas-storage.fixture";
import { studyCommands as commands } from "./study-commands";

const fixture = async () => {
  const storage = canvasStorage();
  const projectFiles = createMemoryRepoFiles();
  await commands["study.create"].run(
    ...makeCommandArgs({
      storage,
      overrides: { projectFiles },
      params: { id: "tabs", title: "Tabs", group: "Workbench", duration: 7 },
    }),
  );
  return { storage, projectFiles };
};

test("creates a buildable study and deletes its files", async () => {
  const context = await fixture();
  const study = await commands["study.read"].run(
    ...makeCommandArgs({ ...context, overrides: { projectFiles: context.projectFiles }, params: { study: "tabs" } }),
  );
  expect(study).toMatchObject({
    ok: true,
    sources: expect.objectContaining({ "study.canvas.tsx": expect.any(String) }),
  });
  const resources = new Set(["design/motion/studies/tabs/study.canvas.tsx"]);
  await commands["study.delete"].run(
    ...makeCommandArgs({
      ...context,
      overrides: {
        projectFiles: context.projectFiles,
        resources: {
          removed: async ({ id }) => {
            resources.delete(id);
          },
        },
      },
      params: { study: "tabs" },
    }),
  );
  expect(resources.size).toBe(0);
  expect(await context.projectFiles.exists("design/motion/studies/tabs")).toBe(false);
  expect(
    await commands["study.list"].run(
      ...makeCommandArgs({ ...context, overrides: { projectFiles: context.projectFiles }, params: {} }),
    ),
  ).toEqual({ studies: [] });
});

test("rejects duplicate studies without replacing their content", async () => {
  const context = await fixture();
  await expect(
    commands["study.create"].run(
      ...makeCommandArgs({
        ...context,
        overrides: { projectFiles: context.projectFiles },
        params: { id: "tabs", title: "Replacement", group: "Workbench" },
      }),
    ),
  ).rejects.toThrow("already exists");
  expect(await context.projectFiles.readText("design/motion/studies/tabs/study.json")).toContain('"Tabs"');
});

test("notifies the host after study deletion so cached resources are removed", async () => {
  const context = await fixture();
  const removed: unknown[] = [];
  await commands["study.delete"].run(
    ...makeCommandArgs({
      ...context,
      overrides: {
        projectFiles: context.projectFiles,
        resources: {
          removed: async (resource) => {
            expect(await context.projectFiles.exists("design/motion/studies/tabs")).toBe(false);
            removed.push(resource);
          },
        },
      },
      params: { study: "tabs" },
    }),
  );
  expect(removed).toEqual([{ type: "canvas", id: "design/motion/studies/tabs/study.canvas.tsx" }]);
});
