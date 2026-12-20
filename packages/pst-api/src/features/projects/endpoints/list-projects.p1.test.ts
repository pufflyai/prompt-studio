import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import type { AppBindings } from "../../../types";

let app: OpenAPIHono<AppBindings>;
let closeApp: () => Promise<void>;
let tempRoot: string;

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-list-projects-test-"));
  ({ app, close: closeApp } = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
  }));
});

afterAll(async () => {
  await closeApp();
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("GET /v1/projects/query", () => {
  test("returns empty array when no projects exist", async () => {
    const res = await app.request("/v1/projects/query");

    expect(res.status).toBe(200);

    const body = (await res.json()).items;
    expect(body).toEqual([]);
  });

  test("returns all projects", async () => {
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

  test("returns 400 when unknown query params are provided", async () => {
    const res = await app.request("/v1/projects/query?x=1");
    expect(res.status).toBe(400);
  });
});
