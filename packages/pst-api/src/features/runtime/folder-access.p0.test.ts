import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listBlockedProjectFolders } from "./folder-access";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pstdio-folder-access-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")(
  "lists only refused folders, even after the refusal marked their workspace as failed",
  async () => {
    for (const name of ["denied", "readable"]) mkdirSync(join(root, name));
    chmodSync(join(root, "denied"), 0o000);
    const ids = ["denied", "readable", "missing", "no-workspace"];

    const blocked = await listBlockedProjectFolders({
      projectService: { list: async () => ids.map((id) => ({ id })) },
      workspaceService: {
        getDefault: async (id: string) =>
          id === "no-workspace"
            ? null
            : ({ execution_kind: "local", provider_state: "failed", root_path: join(root, id) } as never),
      },
    });

    chmodSync(join(root, "denied"), 0o700);
    expect(blocked).toEqual([join(root, "denied")]);
  },
);

test("stops waiting for a pending read when the runtime shuts down", async () => {
  const shutdown = new AbortController();
  const blocked = listBlockedProjectFolders(
    { projectService: { list: () => new Promise(() => {}) }, workspaceService: { getDefault: async () => null } },
    shutdown.signal,
  );
  shutdown.abort();
  expect(await blocked).toEqual([]);
});
