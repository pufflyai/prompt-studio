import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { EventBus } from "./features/sync/event-bus";
import { openSqliteAppDomain } from "./open-sqlite-app-domain";

const options = (home: string) => ({
  home,
  storageRoot: join(home, "storage"),
  experimental: true,
  eventBus: new EventBus(),
  workspaceHooks: {},
  identity: () => undefined,
  cleanup: {
    onCleanupError: (error: unknown) => {
      throw error;
    },
    onRepaired: () => {},
  },
  beforeFileWrite: async () => {
    throw new Error("writes unavailable");
  },
});

test("SQLite local startup owns one writer across recovery, full state, shared project info and restart", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-domain-"));
  const input = options(home);
  let locked = 0;
  try {
    await expect(openSqliteAppDomain({ ...input, experimental: false })).rejects.toThrow("disabled");
    expect(existsSync(join(home, "app.db"))).toBe(false);
    const first = await openSqliteAppDomain({
      ...input,
      lifecycle: {
        onDatabaseLockAcquired: () => {
          locked++;
        },
      },
    });
    const { deviceId } = first;
    try {
      expect(locked).toBe(1);
      await expect(openSqliteAppDomain(input)).rejects.toThrow("in use");
      await first.domain.projectService.create({ id: "p", name: "Local" });
      await first.domain.projectInfoService.write("p", { name: "Shared" });
      const file = await first.domain.fileService.upload({
        project_id: "p",
        file_name: "hello.txt",
        file_kind: "attachment",
        data: Buffer.from("hello"),
      });
      const snapshot = await first.domain.syncService.getFullState();
      expect(snapshot.projects).toContainEqual(expect.objectContaining({ id: "p" }));
      expect(snapshot.files).toContainEqual(expect.objectContaining({ id: file.id }));
    } finally {
      await Promise.all([first.close(), first.close()]);
    }
    expect(existsSync(join(home, "pstdio.db"))).toBe(false);
    const next = await openSqliteAppDomain(input);
    try {
      expect(next.deviceId).toBe(deviceId);
      expect(await next.domain.projectInfoService.read("p")).toMatchObject({ name: "Shared" });
      expect(await next.domain.projectService.delete("p")).toBe(true);
      expect((await next.domain.syncService.getFullState()).files).toEqual([]);
      expect(existsSync(join(home, "records", "p"))).toBe(false);
    } finally {
      await next.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("SQLite startup rejects legacy data and releases the writer after an interrupted open", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-domain-abort-"));
  const input = options(home);
  try {
    const legacy = join(home, "pstdio.db");
    writeFileSync(legacy, "existing");
    await expect(openSqliteAppDomain(input)).rejects.toThrow("empty home");
    expect(await Bun.file(legacy).text()).toBe("existing");
    expect(existsSync(join(home, "app.db"))).toBe(false);
    rmSync(legacy);
    await expect(
      openSqliteAppDomain({
        ...input,
        lifecycle: {
          onDatabaseLockAcquired() {
            throw new Error("stop");
          },
        },
      }),
    ).rejects.toThrow("stop");
    const opened = await openSqliteAppDomain(input);
    await opened.close();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("failed startup repair releases the writer without removing an active project's data", async () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-domain-repair-"));
  const input = options(home);
  try {
    const first = await openSqliteAppDomain(input);
    try {
      await first.domain.projectService.create({ id: "p", name: "Live" });
      await first.domain.projectInfoService.write("p", { name: "Keep me" });
      first.state.local.meta.set("project-files:p", "delete");
    } finally {
      await first.close();
    }
    await expect(openSqliteAppDomain(input)).rejects.toThrow("disagrees with registry");
    const repair = openSqliteDatabase({ home, experimental: true });
    try {
      createSqliteCoreServices(repair.db).meta.remove("project-files:p");
    } finally {
      repair.close();
    }
    const next = await openSqliteAppDomain(input);
    try {
      expect(await next.domain.projectInfoService.read("p")).toMatchObject({ name: "Keep me" });
    } finally {
      await next.close();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
