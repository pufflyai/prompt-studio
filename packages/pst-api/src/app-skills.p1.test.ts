import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { legacyExtensionApi, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { createAppSkillService } from "./app-skills";
import { listSkillsHandler, listSkillsRoute } from "./features/skills/endpoints/list-skills";
import { querySkillsHandler, querySkillsRoute } from "./features/skills/endpoints/query-skills";
import { skillCatalogFixture } from "./services/records-skills/catalog.fixture";
import type { AppBindings } from "./types";

test("the selected Records provider exposes its actual admitted skill catalog", async () => {
  const f = await skillCatalogFixture();
  const service = createAppSkillService({
    extensionApiMode: recordsExtensionApi,
    records: {
      records: f.state.records,
      preferences: f.state.core.preferences,
      catalog: f.catalog,
      readSource: f.readSource,
    },
  });
  try {
    const installed = await f.install("skills", ["records"]);
    await installed.records.commit({
      operationId: "create",
      edits: [
        {
          id: "review",
          kind: "skill",
          replace: { name: "review", description: "Review", files: { "SKILL.md": "# Review" } },
        },
      ],
    });
    expect(service.storage).toBe("records");
    expect((await service.getByName("p", "review"))?.files[0]?.content).toBe("# Review");
    const app = new OpenAPIHono<AppBindings>()
      .openapi(listSkillsRoute, listSkillsHandler({ skillService: service }))
      .openapi(querySkillsRoute, querySkillsHandler({ skillService: service }));
    const list = await app.request("/projects/p/skills");
    expect(list.status).toBe(200);
    expect((await list.json())[0]).toMatchObject({
      name: "review",
      sourceKind: "extension",
      extensionId: "example.skills",
      files: [{ path: "SKILL.md", content: "# Review" }],
    });
    const page = await app.request("/projects/p/skills/query?limit=1");
    expect(page.status).toBe(200);
    expect(await page.json()).toMatchObject({ items: [{ name: "review" }], nextCursor: null });
  } finally {
    await service.close();
    await f.close();
  }
});

test("an app provider requires its matching real skill dependencies before composition", () => {
  expect(() => createAppSkillService({ extensionApiMode: recordsExtensionApi })).toThrow(
    "Records skill catalog dependencies",
  );
  expect(() => createAppSkillService({ extensionApiMode: legacyExtensionApi })).toThrow(
    "Legacy skill catalog dependencies",
  );
});
