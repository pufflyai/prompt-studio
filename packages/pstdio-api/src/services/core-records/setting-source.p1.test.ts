import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteCoreServices,
  createSqliteExtensionSettingsAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { createExtensionSettingsService } from "../../features/extensions/extension-settings-service";
import { EventBus } from "../../features/sync/event-bus";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createPersonalIdentity } from "../personal-history/identity";
import { createAppRecordsServices } from "../records/service";
import { preferenceId } from "./preferences-layout";

const workflow = (id: string) => ({
  completedStatusIds: [id],
  blockedStatusIds: [],
  activeStatusIds: [],
  mergeTargetStatusId: null,
});
const defaultWorkflow = workflow("declared-default");
const address = {
  scope: "project",
  scopeId: "p",
  projectId: "p",
  extensionId: "pstdio.planner",
  key: "setting:workflow.statuses",
};
const stored = (value: ReturnType<typeof workflow>) => ({ value, created_at: "2026-12-01T00:00:00.000Z" });
const failure = (run: () => void) => {
  try {
    run();
  } catch (error) {
    return error;
  }
};

const fixture = async () => {
  const home = mkdtempSync(join(tmpdir(), "setting-source-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const installed = local.extensions.register({
    install_name: "planner",
    extension_id: address.extensionId,
    display_name: "Planner",
    source_kind: "local_path",
    source_path: join(home, "planner"),
  });
  local.extensions.enable("p", installed.id);
  const listeners = new Set<() => void>();
  let signedIn = true;
  const identity = createPersonalIdentity({
    account: {
      watch: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      status: async () => ({
        login: signedIn
          ? {
              managerOrigin: "https://manager.example",
              relayOrigin: "https://relay.example",
              accountId: "alice",
              deviceId: "device",
            }
          : null,
        cloudProjects: [],
        cloudProjectsLoaded: true,
        features: null,
      }),
    },
    eventBus: new EventBus(),
    changed: () => {},
  });
  await identity.read();
  const services = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    deviceId: "device",
    local,
    privateOwner: async () => {
      const login = await identity.read();
      return login
        ? { owner: { managerOrigin: login.managerOrigin, accountId: login.accountId }, signal: identity.signal }
        : undefined;
    },
  });
  const store = createSqliteExtensionSettingsAppService(connection.db, services.core.preferences);
  const settings = createExtensionSettingsService({ extensionSettingsDBService: store });
  const context = {
    extensionId: address.extensionId,
    extensionInstanceId: `project-extension:${JSON.stringify(["p", installed.id])}`,
    installedExtensionId: installed.id,
    definitions: [
      {
        extensionId: address.extensionId,
        key: "workflow.statuses",
        scope: "project" as const,
        type: "object" as const,
        default: defaultWorkflow,
      },
    ],
  };
  let reads = 0;
  const deviceGet = local.preferences.get;
  local.preferences.get = (key) => {
    reads++;
    return deviceGet(key);
  };
  const identityRead = identity.read;
  identity.read = () => {
    reads++;
    return identityRead();
  };
  type Gate = ReturnType<typeof Promise.withResolvers<void>>;
  let gate: { entered: Gate; release: Gate } | undefined;
  const forOwner = services.records.forOwner;
  services.records.forOwner = (owner) => {
    const records = forOwner(owner);
    return {
      ...records,
      async get(id: string) {
        reads++;
        const row = await records.get(id);
        if (
          gate &&
          owner.ownerId === "core" &&
          (!owner.space || owner.space.type === "project") &&
          id === preferenceId(address)
        ) {
          const current = gate;
          gate = undefined;
          current.entered.resolve();
          await current.release.promise;
        }
        return row;
      },
    };
  };
  return {
    ...services,
    identity,
    settings,
    context,
    local,
    source: () =>
      services.core.settingSource({
        owner: { projectId: "p", ownerId: address.extensionId },
        context,
        key: "workflow.statuses",
        identity,
        store,
      }),
    get reads() {
      return reads;
    },
    privateOwner: {
      projectId: "p",
      ownerId: "core",
      space: { type: "private" as const, userId: JSON.stringify(["https://manager.example", "alice"]) },
    },
    holdProjectRead() {
      gate = { entered: Promise.withResolvers<void>(), release: Promise.withResolvers<void>() };
      return gate;
    },
    async signIn(value: boolean) {
      signedIn = value;
      for (const listener of listeners) listener();
      await identity.read();
    },
    removeOwner: () => local.extensions.removeProject("p", installed.id),
    restoreOwner: () => local.extensions.enable("p", installed.id),
    async close() {
      gate?.release.resolve();
      await services.records.close();
      await identity.close();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};

test("setting sources preserve the actual workflow object/default, expire device ABA, and check metadata only", async () => {
  const f = await fixture();
  let stop = () => {};
  try {
    expect((await f.settings.get(f.context, "workflow.statuses")).value).toEqual(defaultWorkflow);
    const source = f.source();
    expect((await source.capture()).value).toMatchObject({ source: "default", value: defaultWorkflow });
    const chosen = workflow("chosen-status");
    await f.core.preferences.set({ ...address, sync: "device", value: stored(chosen) });
    const first = await source.capture();
    expect(first.value.value).toEqual(chosen);
    let wakes = 0;
    stop = source.watch(() => {
      wakes++;
    });
    await f.core.preferences.set({ ...address, sync: "device", value: stored(workflow("other-status")) });
    await f.core.preferences.set({ ...address, sync: "device", value: stored(chosen) });
    expect(wakes).toBeGreaterThan(0);
    expect(failure(() => source.check(first.revision))).toMatchObject({ code: "model_read_stale" });
    const current = await source.capture();
    const before = f.reads;
    expect(source.check(current.revision)).toBeUndefined();
    expect(f.reads).toBe(before);
    expect(JSON.stringify(current.revision)).not.toContain("chosen-status");
  } finally {
    stop();
    await f.close();
  }
});

test("a setting read held across a real Core preference write cannot attach newer metadata to its old value", async () => {
  const f = await fixture();
  let pending: Promise<unknown> | undefined;
  let held: ReturnType<typeof f.holdProjectRead> | undefined;
  try {
    await f.settings.set(f.context, "workflow.statuses", workflow("before"));
    const source = f.source();
    held = f.holdProjectRead();
    pending = source.capture();
    void pending.catch(() => {});
    await held.entered.promise;
    await f.records.forOwner({ projectId: "p", ownerId: "core" }).commit({
      operationId: "incoming-setting",
      edits: [{ id: preferenceId(address), kind: "preference", set: { "/value": stored(workflow("after")) } }],
    });
    held.release.resolve();
    await expectRejection(pending).toMatchObject({ code: "model_read_stale" });
    expect((await source.capture()).value.value).toEqual(workflow("after"));
  } finally {
    held?.release.resolve();
    await pending?.catch(() => {});
    await f.close();
  }
});

test("setting sources bind the actual owner mapping and expire same-account sign-out/sign-in", async () => {
  const f = await fixture();
  let stop = () => {};
  try {
    await f.core.preferences.set({ ...address, sync: "personal", value: stored(workflow("personal")) });
    const source = f.source();
    const first = await source.capture();
    expect(first.value.value).toEqual(workflow("personal"));
    let wakes = 0;
    stop = source.watch(() => {
      wakes++;
    });
    await f.signIn(false);
    expect(wakes).toBeGreaterThan(0);
    expect(failure(() => source.check(first.revision))).toMatchObject({ code: "model_read_stale" });
    await f.signIn(true);
    expect(failure(() => source.check(first.revision))).toMatchObject({ code: "model_read_stale" });
    const current = await source.capture();
    f.removeOwner();
    expect(failure(() => source.check(current.revision))).toMatchObject({ code: "model_source_changed" });
    await expectRejection(source.capture()).toMatchObject({ code: "model_source_changed" });
    f.restoreOwner();
    expect((await source.capture()).value.value).toEqual(workflow("personal"));
  } finally {
    stop();
    await f.close();
  }
});

test("mapping removal during an awaited preference read rejects instead of returning a default", async () => {
  const f = await fixture();
  let held: ReturnType<typeof f.holdProjectRead> | undefined;
  let pending: ReturnType<ReturnType<typeof f.source>["capture"]> | undefined;
  try {
    await f.settings.set(f.context, "workflow.statuses", workflow("owned"));
    const source = f.source();
    held = f.holdProjectRead();
    pending = source.capture();
    void pending.catch(() => {});
    await held.entered.promise;
    f.removeOwner();
    held.release.resolve();
    await expectRejection(pending).toMatchObject({ code: "model_source_changed" });
  } finally {
    held?.release.resolve();
    await pending?.catch(() => {});
    await f.close();
  }
});

test("recreating the same actual owner mapping during a read keeps the pinned preference slot", async () => {
  const f = await fixture();
  let held: ReturnType<typeof f.holdProjectRead> | undefined;
  let pending: ReturnType<ReturnType<typeof f.source>["capture"]> | undefined;
  try {
    await f.settings.set(f.context, "workflow.statuses", workflow("owned"));
    const source = f.source();
    held = f.holdProjectRead();
    pending = source.capture();
    await held.entered.promise;
    f.removeOwner();
    f.restoreOwner();
    held.release.resolve();
    expect((await pending).value.value).toEqual(workflow("owned"));
  } finally {
    held?.release.resolve();
    await pending?.catch(() => {});
    await f.close();
  }
});

test("a setting capture cannot pair a fulfilled old identity read with a newer account revision", async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = f.identity.read;
  let hold = true;
  let pending: ReturnType<ReturnType<typeof f.source>["capture"]> | undefined;
  try {
    await f.core.preferences.set({ ...address, sync: "personal", value: stored(workflow("personal")) });
    f.identity.read = async () => {
      const login = await read();
      if (hold) {
        hold = false;
        entered.resolve();
        await release.promise;
      }
      return login;
    };
    const source = f.source();
    pending = source.capture();
    await entered.promise;
    await f.signIn(false);
    release.resolve();
    expect((await pending).value).toMatchObject({ source: "default", value: defaultWorkflow });
  } finally {
    release.resolve();
    await pending?.catch(() => {});
    await f.close();
  }
});

test("cancelled queued captures drain, and fresh captures inside a held writer reject", async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let writing: Promise<void> | undefined;
  let pending: ReturnType<ReturnType<typeof f.source>["capture"]> | undefined;
  try {
    const source = f.source();
    writing = f.core.preferences.withOwnerAdmission(address.extensionId, async () => {
      await expectRejection(source.capture()).toMatchObject({ code: "model_input_invalid" });
      entered.resolve();
      await release.promise;
    });
    await entered.promise;
    const controller = new AbortController();
    pending = source.capture({ signal: controller.signal });
    controller.abort(new Error("caller cancelled"));
    await expectRejection(pending).toMatchObject({ message: "caller cancelled" });
    release.resolve();
    await writing;
    expect((await source.capture()).value.source).toBe("default");
  } finally {
    release.resolve();
    await Promise.allSettled([writing, pending]);
    await f.close();
  }
});

test("closed source handles fail metadata validation without re-opening or reading values", async () => {
  const f = await fixture();
  try {
    const source = f.source();
    const captured = await source.capture();
    await f.records.close();
    const before = f.reads;
    expect(failure(() => source.check(captured.revision))).toMatchObject({ code: "model_read_stale" });
    expect(f.reads).toBe(before);
  } finally {
    await f.close();
  }
});

test("a retained private transition skipped while signed out does not invalidate or wake setting readers", async () => {
  const f = await fixture();
  const forOwner = f.records.forOwner;
  let stop = () => {};
  try {
    let fail = true;
    f.records.forOwner = (owner) => {
      const records = forOwner(owner);
      return {
        ...records,
        async get(id: string) {
          if (fail && !owner.space && id === preferenceId(address)) {
            fail = false;
            throw new Error("Project preference read interrupted");
          }
          return records.get(id);
        },
      };
    };
    await expectRejection(
      f.core.preferences.set({ ...address, sync: "personal", value: stored(workflow("personal")) }),
    ).toThrow("Project preference read interrupted");
    f.records.forOwner = forOwner;
    await f.signIn(false);
    const source = f.source();
    let wakes = 0;
    stop = source.watch(() => {
      wakes++;
    });
    const first = await source.capture();
    await source.capture();
    expect(wakes).toBe(0);
    expect(source.check(first.revision)).toBeUndefined();
  } finally {
    f.records.forOwner = forOwner;
    stop();
    await f.close();
  }
});

for (const partialDeviceProgress of [false, true]) {
  test(`failed preference recovery wakes readers only for actual progress (device progress: ${partialDeviceProgress})`, async () => {
    const f = await fixture();
    const forOwner = f.records.forOwner;
    const remove = f.local.preferences.remove;
    let stop = () => {};
    const projectFailure = () => {
      f.records.forOwner = (owner) => {
        const records = forOwner(owner);
        return {
          ...records,
          async get(id: string) {
            if (!owner.space && id === preferenceId(address)) throw new Error("Project preference read interrupted");
            return records.get(id);
          },
        };
      };
    };
    try {
      if (partialDeviceProgress) {
        await f.core.preferences.set({ ...address, sync: "device", value: stored(workflow("old-device")) });
        f.local.preferences.remove = () => {
          throw new Error("Device cleanup interrupted");
        };
      } else projectFailure();
      await expectRejection(
        f.core.preferences.set({ ...address, sync: "personal", value: stored(workflow("personal")) }),
      ).toThrow(partialDeviceProgress ? "Device cleanup interrupted" : "Project preference read interrupted");
      f.local.preferences.remove = remove;
      projectFailure();
      // The completed private write's existing metadata event precedes this recovery observation.
      await new Promise<void>((resolve) => setImmediate(resolve));
      const source = f.source();
      let wakes = 0;
      stop = source.watch(() => {
        wakes++;
      });
      await expectRejection(source.capture()).toThrow("Project preference read interrupted");
      if (partialDeviceProgress) {
        expect(wakes).toBeGreaterThan(0);
        expect(
          f.local.preferences.get({
            scope: "project",
            scope_id: "p",
            extension_id: address.extensionId,
            key: address.key,
          }),
        ).toBeNull();
      } else expect(wakes).toBe(0);
    } finally {
      f.records.forOwner = forOwner;
      f.local.preferences.remove = remove;
      stop();
      await f.close();
    }
  });
}

test("private setting notifications start fresh captures that wait for the existing preference owner", async () => {
  const f = await fixture();
  const release = Promise.withResolvers<void>();
  const wrote = Promise.withResolvers<void>();
  let writing: Promise<void> | undefined;
  let capture: Promise<unknown> | undefined;
  let delivered = false;
  let stop = () => {};
  try {
    await f.core.preferences.set({ ...address, sync: "personal", value: stored(workflow("before")) });
    const source = f.source();
    await source.capture();
    stop = source.watch(() => {
      capture ??= source.capture().then((value: unknown) => {
        delivered = true;
        return value;
      });
      void capture.catch(() => {});
    });
    writing = f.core.preferences.withOwnerAdmission(address.extensionId, async () => {
      await f.records.forOwner(f.privateOwner).commit({
        operationId: "private-setting-update",
        edits: [{ id: preferenceId(address), kind: "preference", set: { "/value": stored(workflow("after")) } }],
      });
      wrote.resolve();
      await release.promise;
    });
    await wrote.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(capture).toBeDefined();
    expect(delivered).toBe(false);
    release.resolve();
    await writing;
    expect(await capture).toMatchObject({ value: { value: workflow("after") } });
  } finally {
    stop();
    release.resolve();
    await Promise.allSettled([writing, capture]);
    await f.close();
  }
});
