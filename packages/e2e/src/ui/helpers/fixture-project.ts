import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { folderProjectInput } from "../../helpers/folder-project";
import { uiOrigin } from "../../ui-server";

const testRoot = resolve(import.meta.dirname, "../../../../../__test-tmp__");

/** Open the dashboard on a new project that has only the extension in `src/fixtures/<name>` added to it. */
export const createFixtureProject = async (page: Page, request: APIRequestContext, name: string) => {
  mkdirSync(testRoot, { recursive: true });
  const sourcePath = mkdtempSync(join(testRoot, `${name}-`));
  let projectId: string | undefined;
  const remove = async () => {
    try {
      if (projectId) expect((await request.delete(`${uiOrigin}/v1/projects/${projectId}`)).ok()).toBe(true);
    } finally {
      rmSync(sourcePath, { force: true, recursive: true });
    }
  };
  try {
    execFileSync("bun", [
      "build",
      join(import.meta.dirname, `../../fixtures/${name}/extension.tsx`),
      "--target=bun",
      "--outfile",
      join(sourcePath, "extension.ts"),
    ]);
    const manifest = { name, publisher: "e2e", version: "0.1.0", main: "extension.ts", type: "module" };
    writeFileSync(
      join(sourcePath, "package.json"),
      JSON.stringify({ ...manifest, engines: { pstdio: `^${EXTENSION_API_VERSION}` } }),
    );
    const projectPath = join(sourcePath, "project");
    mkdirSync(projectPath);
    const project = await request.post(`${uiOrigin}/v1/projects`, { data: folderProjectInput({ name }, projectPath) });
    expect(project.ok(), await project.text()).toBe(true);
    projectId = (await project.json()).id as string;
    const extensionId = `e2e.${name}`;
    const enabled = await request.post(`${uiOrigin}/v1/projects/${projectId}/extensions/installed/${name}/enable`, {
      data: {
        displayName: name,
        extensionId,
        manifest: { id: extensionId, name },
        name,
        sourceHash: name,
        sourceKind: "local_path",
        sourcePath,
        sourceRef: null,
        version: manifest.version,
      },
    });
    expect(enabled.ok(), await enabled.text()).toBe(true);
    await page.addInitScript((id) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", id);
    }, projectId);
    return { extensionPath: `/projects/${projectId}/extensions/${extensionId}`, remove };
  } catch (error) {
    await remove();
    throw error;
  }
};
