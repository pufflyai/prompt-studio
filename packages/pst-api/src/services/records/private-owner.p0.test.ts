import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { EventBus } from "../../features/sync/event-bus";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createPersonalIdentity } from "../personal-history/identity";
import { readPrivateRecordOwner } from "./private-owner";
import { createAppRecordsServices } from "./service";

const accountFixture = () => {
  let accountId: string | null = "alice";
  let changed = () => {};
  let reads = 0;
  let watches = 0;
  let hold: { entered: () => void; released: Promise<void> } | undefined;
  const identity = createPersonalIdentity({
    account: {
      watch(listener) {
        watches++;
        changed = listener;
        return () => {
          watches--;
        };
      },
      async status() {
        reads++;
        const selected = accountId;
        const blocked = hold;
        hold = undefined;
        blocked?.entered();
        await blocked?.released;
        return {
          login: selected
            ? {
                accountId: selected,
                deviceId: "device",
                managerOrigin: "https://manager.example",
                relayOrigin: "https://relay.example",
              }
            : null,
          cloudProjects: [],
          cloudProjectsLoaded: true,
          features: null,
        };
      },
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  return {
    identity,
    get reads() {
      return reads;
    },
    get watches() {
      return watches;
    },
    holdNextRead() {
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      hold = { entered: entered.resolve, released: release.promise };
      return { entered: entered.promise, release: release.resolve };
    },
    change(next: string | null) {
      accountId = next;
      changed();
    },
  };
};

test("private owner resolution returns the shared identity's current lease on its first accepted read", async () => {
  const f = accountFixture();
  try {
    const lease = await readPrivateRecordOwner(f.identity);
    expect(lease?.owner).toEqual({ managerOrigin: "https://manager.example", accountId: "alice" });
    expect(lease?.signal).toBe(f.identity.signal);
    expect(lease?.signal.aborted).toBe(false);
    expect(f.reads).toBe(1);
    expect(f.watches).toBe(1);
    const again = await readPrivateRecordOwner(f.identity);
    expect(again?.signal).toBe(lease?.signal);
    expect(f.reads).toBe(1);
    f.change("alice");
    expect(lease?.signal.aborted).toBe(true);
    const refreshed = await readPrivateRecordOwner(f.identity);
    expect(refreshed?.signal).toBe(f.identity.signal);
    expect(refreshed?.signal.aborted).toBe(false);
    expect(f.watches).toBe(1);
  } finally {
    await f.identity.close();
  }
  expect(f.watches).toBe(0);
});

test("an owner read held across an account notification uses the accepted principal and its matching signal", async () => {
  const f = accountFixture();
  const held = f.holdNextRead();
  const pending = readPrivateRecordOwner(f.identity);
  try {
    await held.entered;
    f.change("bob");
    const current = await readPrivateRecordOwner(f.identity);
    held.release();
    const resolved = await pending;
    expect(resolved?.owner.accountId).toBe("bob");
    expect(resolved?.signal).toBe(current?.signal);
    expect(resolved?.signal.aborted).toBe(false);
    f.change(null);
    expect(resolved?.signal.aborted).toBe(true);
    expect(await readPrivateRecordOwner(f.identity)).toBeUndefined();
  } finally {
    held.release();
    await pending.catch(() => {});
    await f.identity.close();
  }
});

test("a closed identity cannot issue another private lease and its pending read stays identity-owned", async () => {
  const f = accountFixture();
  const held = f.holdNextRead();
  const pending = readPrivateRecordOwner(f.identity);
  const observed = pending.catch((error: unknown) => error);
  await held.entered;
  const closing = f.identity.close();
  held.release();
  await closing;
  expect(await observed).toBeInstanceOf(Error);
  await expectRejection(readPrivateRecordOwner(f.identity)).toThrow("Personal identity is closed");
  expect(f.watches).toBe(0);
});

test("the actual private preference owner keeps its project copy through sign-out and Records reopen", async () => {
  const f = accountFixture();
  const home = mkdtempSync(join(tmpdir(), "private-owner-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const open = () =>
    createAppRecordsServices({
      home,
      storageRoot: join(home, "storage"),
      deviceId: "device",
      local,
      privateOwner: () => readPrivateRecordOwner(f.identity),
    });
  let services = open();
  const key = { scope: "project", scopeId: "p", extensionId: "example.a", key: "view" };
  try {
    await services.core.preferences.set({ ...key, sync: "personal", value: { enabled: true } });
    f.change(null);
    expect(await services.core.preferences.get(key)).toBeNull();
    await services.records.close();
    services = open();
    expect(await services.core.preferences.get(key)).toBeNull();
    f.change("alice");
    expect(await services.core.preferences.get(key)).toMatchObject({ sync: "personal", value: { enabled: true } });
    expect(f.watches).toBe(1);
  } finally {
    await services.records.close();
    await f.identity.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
