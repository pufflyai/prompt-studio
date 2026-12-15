import { expect } from "bun:test";
import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";

export const expectPackagedArtifacts = async (input: {
  baseUrl: string;
  projectId: string;
  headers: Record<string, string>;
  metadata: WorkbenchExtensionMetadata;
}) => {
  const { baseUrl, projectId, headers, metadata } = input;
  const appearanceRes = await fetch(`${baseUrl}/v1/projects/${projectId}/extensions/appearance`, {
    headers,
  });
  expect(appearanceRes.status).toBe(200);
  const appearance = await appearanceRes.json();
  expect(appearance.translations).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.artifacts",
      bundles: expect.objectContaining({ fr: expect.any(Object) }),
    }),
  );
  expect(metadata.pages).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.artifacts",
      localId: "artifacts",
      main: {
        kind: "view",
        presentation: "page",
        view: { kind: "view", extensionId: "pstdio.artifacts", id: "artifacts" },
        cardinality: "one",
      },
      slots: [],
    }),
  );
  expect(metadata.pages).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.artifacts",
      localId: "artifact",
      main: expect.objectContaining({
        kind: "view",
        presentation: "page",
        view: { kind: "view", extensionId: "pstdio.artifacts", id: "artifacts" },
        cardinality: "one",
        tab: expect.objectContaining({
          queryHandlerId: expect.any(String),
          refreshEventIds: ["pstdio.pstdio-artifacts.artifacts.changed"],
        }),
      }),
    }),
  );
  expect(metadata.commands).toContainEqual(expect.objectContaining({ id: "pstdio.artifacts.command.start-creation" }));
  for (const action of ["rename-resource", "delete-resource"]) {
    expect(metadata.commands).toContainEqual(expect.objectContaining({ id: `pstdio.artifacts.command.${action}` }));
  }
  const missingResource = await fetch(
    `${baseUrl}/v1/projects/${projectId}/extensions/commands/pstdio.artifacts.command.resolve-resource/execute`,
    {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ params: { artifactId: crypto.randomUUID() } }),
    },
  );
  expect(missingResource.status).toBe(200);
  expect((await missingResource.json()).outcome).toMatchObject({ status: "success", value: null });
  expect(metadata.resourceKinds).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.artifacts",
      id: "pstdio.artifacts.artifact",
    }),
  );
  expect(metadata.commandPaletteResources).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.artifacts",
      resourceKind: "artifact",
      refreshEventIds: ["pstdio.pstdio-artifacts.artifacts.changed"],
    }),
  );
  const skillsRes = await fetch(`${baseUrl}/v1/projects/${projectId}/skills/query`, {
    headers,
  });
  const skills = (await skillsRes.json()).items;
  expect(skills).toContainEqual(
    expect.objectContaining({
      name: "publish-artifact",
      files: expect.arrayContaining([expect.objectContaining({ path: "SKILL.md" })]),
    }),
  );
};
