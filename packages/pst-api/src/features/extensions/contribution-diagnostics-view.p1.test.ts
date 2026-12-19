import { expect, test } from "bun:test";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { skillCatalogFixture } from "../../services/records-skills/catalog.fixture";
import type { AppBindings } from "../../types";
import { runtimeContributionDiagnostics } from "./contribution-diagnostics-view";
import { extensionDiagnosticsHandler, extensionDiagnosticsRoute } from "./endpoints/extension-diagnostics";

test("invalid saved skills are visible in project extension diagnostics without changing accepted runtime metadata", async () => {
  const f = await skillCatalogFixture();
  try {
    const installed = await f.install("skills", ["records"]);
    await f.workspaces.createDefault({ project_id: "p", root_path: join(f.state.home, "project"), name: "Project" });
    await installed.records.commit({
      operationId: "invalid-skill",
      edits: [{ id: "invalid", kind: "skill", replace: { name: "broken", description: "Broken", files: {} } }],
    });
    const snapshot = f.catalog.readPublishedSnapshot("p")!;
    const acceptedDiagnostics = [...snapshot.runtime.diagnostics];
    expect(await f.service.list("p")).toEqual([]);
    expect(runtimeContributionDiagnostics(f.catalog, "p", snapshot.runtime).map((row) => row.code)).toEqual([
      "invalid_skill_record",
    ]);
    expect(snapshot.runtime.diagnostics).toEqual(acceptedDiagnostics);
    const app = new OpenAPIHono<AppBindings>().openapi(
      extensionDiagnosticsRoute,
      extensionDiagnosticsHandler({
        extensionApiMode: recordsExtensionApi,
        extensionService: { listProjectExtensionInstances: async () => [] },
        extensionRuntimeCatalog: f.catalog,
        workspaceService: f.workspaces,
      }),
    );
    const response = await app.request("/projects/p/extensions/diagnostics?scope=user");
    expect(response.status).toBe(200);
    const body = await response.json();
    const diagnostic = body.roots[0].check.diagnostics.find(
      (row: { code: string }) => row.code === "invalid_skill_record",
    );
    expect(diagnostic).toMatchObject({
      extensionId: "example.skills",
      sourcePath: snapshot.runtime.extensions[0]!.sourcePath,
      metadata: { contributionId: "declared", recordId: "invalid" },
    });
    expect(body.roots[0].check.warningCount).toBeGreaterThanOrEqual(1);
    await f.instances.update(installed.instance.id, { enabled: false });
    f.catalog.invalidate({ projectId: "p", reason: "enablement_changed" });
    expect(runtimeContributionDiagnostics(f.catalog, "p", snapshot.runtime)).toEqual([]);
    const disabled = await app.request("/projects/p/extensions/diagnostics?scope=user");
    expect(
      (await disabled.json()).roots[0].check.diagnostics.some(
        (row: { code: string }) => row.code === "invalid_skill_record",
      ),
    ).toBe(false);
  } finally {
    await f.close();
  }
});
