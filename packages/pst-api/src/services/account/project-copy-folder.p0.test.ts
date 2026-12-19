import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requestManualCopy } from "./project-copy-retry";
import { createProjectCopyStore, type ProjectCopy } from "./project-copy-store";

const copy: ProjectCopy = {
  managerOrigin: "https://accounts.example.test",
  accountId: "alice",
  deviceId: "desktop",
  projectId: "notes",
  name: "Notes",
  phase: "downloading",
  automatic: true,
};

test.each([
  ["without a folder stays automatic, so opening it asks where its files go", undefined, true as const, undefined],
  ["with a folder is prepared in that folder", "/work/notes", undefined, "/work/notes"],
])("retrying an automatic download %s", async (_name, folder, automatic, stored) => {
  const root = await mkdtemp(join(tmpdir(), "copy-folder-"));
  try {
    const copies = createProjectCopyStore(join(root, "account.json"));
    await copies.write(copy);
    const errors = new Map([["key", "failed"]]);
    await requestManualCopy(copies, errors, copy, folder);
    const [row] = await copies.forAccount(copy);
    expect({ automatic: row?.automatic, folder: row?.folder }).toEqual({ automatic, folder: stored });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a retry without a folder keeps the folder chosen first", async () => {
  const root = await mkdtemp(join(tmpdir(), "copy-folder-"));
  try {
    const copies = createProjectCopyStore(join(root, "account.json"));
    const chosen = { ...copy, automatic: undefined, folder: "/work/notes" };
    await copies.write(chosen);
    await requestManualCopy(copies, new Map(), chosen);
    expect((await copies.forAccount(copy))[0]?.folder).toBe("/work/notes");
    await requestManualCopy(copies, new Map(), chosen, "/work/other");
    expect((await copies.forAccount(copy))[0]?.folder).toBe("/work/other");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
