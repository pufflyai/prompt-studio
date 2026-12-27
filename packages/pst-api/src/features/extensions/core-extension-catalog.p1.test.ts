import { expect } from "bun:test";
import { resolve } from "node:path";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createTestHarnessRecord, createTestHarnessRegistry } from "../harnesses/test-harness-registry";
import { hashExtensionSource, loadExtensionSource } from "./extension-runtime";

const enableSource = async (handle: EndpointApp, projectId: string, sourcePath: string, installName: string) => {
  const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: handle.deps.extensionApiMode });
  await handle.deps.extensionService.enableInstalledSourceForProject({
    projectId,
    installName,
    displayName: loaded.metadata.displayName,
    extensionId: loaded.metadata.id,
    manifest: loaded.manifest,
    name: loaded.metadata.name,
    sourceHash: hashExtensionSource(sourcePath),
    sourcePath,
    version: loaded.metadata.version ?? null,
  });
  return loaded;
};

const createProject = async (handle: EndpointApp, name: string) => {
  const res = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name })),
  });
  expect(res.status).toBe(201);
  return res.json() as Promise<{ id: string }>;
};

testProjectHome("lists core extension templates and skills as extension-backed records", async ({ open, mode }) => {
  const handle = await open({
    harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("claude-code", { availability: "INSTALLED" })]),
  });
  try {
    const project = await createProject(handle, "Core Catalog Project");
    const planner = await enableSource(
      handle,
      project.id,
      resolve(import.meta.dirname, "../../../../../extensions/pstdio-planner"),
      "pstdio-planner",
    );
    await enableSource(
      handle,
      project.id,
      resolve(import.meta.dirname, "../../../../../extensions/pstdio-skills"),
      "pstdio-skills",
    );
    const metadataRes = await handle.app.request(`/v1/projects/${project.id}/extensions/ui`);
    expect(metadataRes.status).toBe(200);
    const metadata = (await metadataRes.json()) as {
      templates: Array<{ localId: string; extensionId: string }>;
      templateTypes: Array<{ localId: string; label: string; commands?: Record<string, string> }>;
    };
    expect(planner.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    if (mode.storage === "legacy") {
      // Both hosts admit API 0.7. Only Records can register Planner's storage kinds.
      const { runtime } = await handle.deps.extensionRuntimeCatalog.get(project.id);
      expect(runtime.diagnostics).toContainEqual(
        expect.objectContaining({
          code: "invalid_contribution_collection",
          severity: "error",
          extensionId: "pstdio.planner",
          metadata: { key: "storage" },
        }),
      );
      expect(metadata.templates.some((template) => template.extensionId === "pstdio.planner")).toBe(false);
      expect(metadata.templateTypes.some((type) => type.localId === "ticket")).toBe(false);
    } else {
      expect(
        metadata.templates.some(
          (template) => template.localId === "implement-ticket" && template.extensionId === "pstdio.planner",
        ),
      ).toBe(true);

      expect(
        metadata.templates.some((template) => template.localId === "prd" && template.extensionId === "pstdio.planner"),
      ).toBe(true);
      expect(metadata.templateTypes.find((type) => type.localId === "ticket")).toMatchObject({
        label: "Ticket",
        commands: {
          list: "pstdio.planner.command.templates.list",
          read: "pstdio.planner.command.templates.read",
          save: "pstdio.planner.command.templates.save",
          delete: "pstdio.planner.command.templates.delete",
        },
      });
    }
    const skillsRes = await handle.app.request(`/v1/projects/${project.id}/skills/query`);
    expect(skillsRes.status).toBe(200);
    const skills = (await skillsRes.json()).items;
    expect(
      skills.some(
        (skill: { install_name?: string; name: string; source_kind: string }) =>
          skill.name === "create-ticket" && skill.source_kind === "extension" && skill.install_name === "planner",
      ),
    ).toBe(mode.storage === "records");

    expect(
      skills.some(
        (skill: { install_name?: string; name: string; source_kind: string }) =>
          skill.name === "create-pstdio-extension" &&
          skill.source_kind === "extension" &&
          skill.install_name === "skills",
      ),
    ).toBe(true);

    expect(
      skills.some(
        (skill: { install_name?: string; name: string; source_kind: string }) =>
          skill.name === "create-pstdio-extension" && skill.install_name === "planner",
      ),
    ).toBe(false);
  } finally {
    await handle.close();
  }
});
