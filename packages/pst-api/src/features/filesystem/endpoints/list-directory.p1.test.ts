import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";

describeProjectApp("GET /v1/filesystem/list", (setup) => {
  let app: EndpointApp["app"];
  let tempRoot: string;
  setup((host, root) => {
    app = host.app;
    tempRoot = root;
  });
  test("lists Git and ordinary directories consistently", async () => {
    const caseDir = realpathSync(mkdtempSync(join(tempRoot, "case-")));
    const repoDir = join(caseDir, "repo");
    const docsDir = join(caseDir, "docs");
    const filePath = join(caseDir, "notes.md");

    mkdirSync(join(repoDir, ".git"), { recursive: true });
    mkdirSync(docsDir, { recursive: true });
    writeFileSync(filePath, "# notes");

    const res = await app.request(`/v1/filesystem/list?path=${encodeURIComponent(caseDir)}`);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      currentPath: string;
      entries: Array<{
        name: string;
        path: string;
        isDirectory: boolean;
      }>;
    };

    expect(body.currentPath).toBe(caseDir);

    const repo = body.entries.find((entry) => entry.name === "repo");
    const docs = body.entries.find((entry) => entry.name === "docs");
    const notes = body.entries.find((entry) => entry.name === "notes.md");

    expect(repo).toEqual({
      name: "repo",
      path: repoDir,
      isDirectory: true,
    });
    expect(docs).toEqual({
      name: "docs",
      path: docsDir,
      isDirectory: true,
    });
    expect(notes).toEqual({
      name: "notes.md",
      path: filePath,
      isDirectory: false,
    });
  });

  test("supports home path alias", async () => {
    const res = await app.request("/v1/filesystem/list?path=~");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      currentPath: string;
      entries: Array<{ name: string }>;
    };

    expect(basename(body.currentPath).length).toBeGreaterThan(0);
    expect(Array.isArray(body.entries)).toBe(true);
  });

  test("returns 400 for file path", async () => {
    const caseDir = mkdtempSync(join(tempRoot, "case-file-"));
    const filePath = join(caseDir, "single-file.txt");
    writeFileSync(filePath, "content");

    const res = await app.request(`/v1/filesystem/list?path=${encodeURIComponent(filePath)}`);
    expect(res.status).toBe(400);

    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("Path is not a directory");
  });
});
