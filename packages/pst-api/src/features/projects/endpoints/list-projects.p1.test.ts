import { describe, expect } from "bun:test";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testEndpoint } from "../../../test-utils/test-with-app";

describe("GET /v1/projects/query", () => {
  testEndpoint("returns empty array when no projects exist", async ({ app }) => {
    const res = await app.request("/v1/projects/query");

    expect(res.status).toBe(200);

    const body = (await res.json()).items;
    expect(body).toEqual([]);
  });

  testEndpoint("returns all projects", async ({ app }) => {
    await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Project A" })),
    });

    await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Project B" })),
    });

    const res = await app.request("/v1/projects/query");

    expect(res.status).toBe(200);

    const body = (await res.json()).items;
    expect(body.length).toBe(2);
    expect(body.map((row: { name: string }) => row.name).sort()).toEqual(["Project A", "Project B"]);
  });

  testEndpoint("returns 400 when unknown query params are provided", async ({ app }) => {
    const res = await app.request("/v1/projects/query?x=1");
    expect(res.status).toBe(400);
  });
});
