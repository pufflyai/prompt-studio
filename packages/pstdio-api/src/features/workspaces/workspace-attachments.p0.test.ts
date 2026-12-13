import { afterEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspaceAttachmentStore } from "./workspace-attachments";

const roots: string[] = [];
const createRoot = async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-attachments-"));
  roots.push(root);
  return root;
};

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { force: true, recursive: true });
});

const scratch = (id: string) => ({
  id,
  label: "Temporary files",
  ownerId: "example.tool",
  cleanup: { kind: "scratch" as const },
});

const service = {
  id: "preview",
  label: "Preview",
  ownerId: "example.tool",
  cleanup: { kind: "command" as const, commandId: "example.tool.command.release", params: { previewId: "42" } },
};

test("recovers registrations after restart and reclaims only the owning workspace's scratch", async () => {
  const root = await createRoot();
  const store = createWorkspaceAttachmentStore(root);
  const first = await store.allocate("workspace-a", scratch("first"));
  const second = await store.allocate("workspace-b", scratch("second"));
  expect(first).toBe(join(root, "scratch", "workspace-a", "first"));
  await writeFile(join(first, "output.txt"), "temporary");

  const reopened = createWorkspaceAttachmentStore(root);
  expect(await reopened.list("workspace-a")).toEqual([scratch("first")]);
  await reopened.releaseAll("workspace-a", async () => {
    throw new Error("Scratch cleanup belongs to the host");
  });

  expect(existsSync(first)).toBe(false);
  expect(existsSync(second)).toBe(true);
  expect(await reopened.list("workspace-a")).toEqual([]);
});

test("preserves registrations for a retry when a disposer fails", async () => {
  const store = createWorkspaceAttachmentStore(await createRoot());
  const path = await store.allocate("workspace-a", scratch("files"));
  await store.register("workspace-a", service, async () => {});
  await store.register("workspace-a", service, async () => {});
  await expect(
    store.releaseAll("workspace-a", async () => {
      throw new Error("provider offline");
    }),
  ).rejects.toThrow("provider offline");
  expect(existsSync(path)).toBe(true);
  expect(await store.list("workspace-a")).toEqual([scratch("files"), { ...service, cleanupFailed: true }]);

  const released: string[] = [];
  await store.releaseAll("workspace-a", async (item) => {
    released.push(item.id);
  });
  expect(released).toEqual(["preview"]);
  expect(existsSync(path)).toBe(false);
});

test("cleanup preserves an external directory if the workspace scratch root is replaced by a link", async () => {
  const root = await createRoot();
  const store = createWorkspaceAttachmentStore(root);
  const path = await store.allocate("workspace-a", scratch("files"));
  const external = join(root, "outside");
  await mkdir(join(external, "files"), { recursive: true });
  await rm(join(path, ".."), { recursive: true });
  await symlink(external, join(path, ".."), "junction");

  await expect(store.releaseAll("workspace-a", async () => {})).rejects.toThrow("scratch");
  expect(existsSync(join(external, "files"))).toBe(true);
  expect(await store.list("workspace-a")).toEqual([{ ...scratch("files"), cleanupFailed: true }]);
});

test("deletion waits for startup after the attachment is recorded", async () => {
  const store = createWorkspaceAttachmentStore(await createRoot());
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const order: string[] = [];
  const registration = store.register("workspace-a", service, async () => {
    entered.resolve();
    await finish.promise;
    order.push("started");
  });
  await entered.promise;
  expect(await store.list("workspace-a")).toEqual([service]);
  const deletion = store.releaseAll("workspace-a", async () => {
    order.push("released");
    release.resolve();
  });
  finish.resolve();
  await Promise.all([registration, deletion, release.promise]);
  expect(order).toEqual(["started", "released"]);
});

test("rejects identities that alias another allocation on a case-insensitive filesystem", async () => {
  const store = createWorkspaceAttachmentStore(await createRoot());
  const path = await store.allocate("workspace-a", scratch("logs"));
  await expect(store.allocate("workspace-a", scratch("Logs"))).rejects.toThrow(
    "Invalid workspace or attachment identity",
  );
  expect(existsSync(path)).toBe(true);
});
