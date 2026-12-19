import { expect, test } from "bun:test";
import type { Settings, UpdateSettingsInput } from "@pstdio/sdk/api";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { getWorkbenchOperations } from "@/workbench/public/index";
import { createSettingsOperations } from "./settings-operations";

const initial: Settings = {
  notifications_enabled: false,
  machine_tokens_enabled: false,
  teams_enabled: false,
  managed_extensions_enabled: false,
  max_concurrent_sessions: null,
};

test("shares settings intent, keeps capabilities confirmed, and reconciles before applying a second write", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  let settings = initial;
  const sent: UpdateSettingsInput[] = [];
  const firstWrite = Promise.withResolvers<Settings>();
  const firstRead = Promise.withResolvers<Settings>();
  const firstResult = { ...initial, notifications_enabled: true };
  const secondResult = { ...firstResult, machine_tokens_enabled: true };
  const owner = createSettingsOperations({
    operations: getWorkbenchOperations(queries),
    read: () => settings,
    accept: (value) => {
      settings = value;
    },
    update: (input) => {
      sent.push(input);
      return sent.length === 1 ? firstWrite.promise : Promise.resolve(secondResult);
    },
    reload: () => (sent.length === 1 ? firstRead.promise : Promise.resolve(secondResult)),
  });

  const first = owner.submit({ notifications_enabled: true });
  const second = owner.submit({ machine_tokens_enabled: true });
  expect(owner.read()).toEqual(secondResult);
  expect(owner.pending()).toEqual({ notifications_enabled: true, machine_tokens_enabled: true });
  expect(settings).toEqual(initial);
  await Promise.resolve();
  expect(sent).toEqual([{ notifications_enabled: true }]);
  firstWrite.resolve(firstResult);
  await Promise.resolve();
  expect(sent).toHaveLength(1);

  firstRead.resolve(firstResult);
  await first.result;
  await second.result;
  expect(owner.read()).toEqual(secondResult);
  expect(owner.pending()).toEqual({});
  expect(settings).toEqual(secondResult);
});

test("a rejected settings write preserves the draft across consumers and projects the newer field", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const first = Promise.withResolvers<Settings>();
  const second = Promise.withResolvers<Settings>();
  let settings = initial;
  const owner = createSettingsOperations({
    operations,
    read: () => settings,
    accept: (value) => {
      settings = value;
    },
    update: (input) => ("notifications_enabled" in input ? first.promise : second.promise),
    reload: async () => ({ ...initial, machine_tokens_enabled: true }),
  });

  const failed = owner.submit({ notifications_enabled: true });
  const later = owner.submit({ machine_tokens_enabled: true });
  first.reject(new Error("Notifications could not be enabled"));
  await expect(failed.result).rejects.toThrow("Notifications could not be enabled");
  expect(owner.read()).toEqual({ ...initial, machine_tokens_enabled: true });
  expect(operations.getSnapshot().recovery[0]?.draft).toEqual({ notifications_enabled: true });
  second.resolve({ ...initial, machine_tokens_enabled: true });
  await later.result;
  expect(operations.getSnapshot().recovery[0]?.draft).toEqual({ notifications_enabled: true });
});

test("a point read can confirm unknown settings before releasing later work", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  let confirmed = initial;
  let cache = initial;
  let writes = 0;
  const owner = createSettingsOperations({
    operations: getWorkbenchOperations(queries),
    read: () => cache,
    accept: (value) => {
      cache = value;
    },
    update: async (input) => {
      if (++writes === 1) throw new PstdioConnectionError(new Error("Response lost"));
      confirmed = { ...confirmed, ...input };
      return confirmed;
    },
    reload: async () => confirmed,
  });
  const first = owner.submit({ notifications_enabled: true });
  const later = owner.submit({ max_concurrent_sessions: 5 });
  await expect(first.result).rejects.toThrow();
  await owner.check(first.id);
  expect(writes).toBe(1);
  confirmed = { ...initial, notifications_enabled: true };
  await owner.check(first.id);
  await later.result;
  expect(writes).toBe(2);
  expect(cache).toEqual({ ...initial, notifications_enabled: true, max_concurrent_sessions: 5 });
});

test("abandoning an unconfirmed settings request releases independently queued changes", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const writes: UpdateSettingsInput[] = [];
  let saved = initial;
  const owner = createSettingsOperations({
    operations,
    read: () => saved,
    accept: (value) => {
      saved = value;
    },
    async update(patch) {
      writes.push(patch);
      if ("notifications_enabled" in patch) throw new PstdioConnectionError(new Error("Response lost"));
      saved = { ...saved, ...patch };
      return saved;
    },
    reload: async () => saved,
  });
  try {
    const first = owner.submit({ notifications_enabled: true });
    const later = owner.submit({ max_concurrent_sessions: 4 });
    await expect(first.result).rejects.toThrow();
    await expect(owner.saveFlags({ notifications_enabled: true })).rejects.toThrow("Check or discard");
    owner.dismiss(first.id);
    expect(writes).toEqual([{ notifications_enabled: true }]);
    operations.discard(first.id);
    await later.result;
    expect(writes).toEqual([{ notifications_enabled: true }, { max_concurrent_sessions: 4 }]);
    expect(owner.read()).toEqual({ ...initial, max_concurrent_sessions: 4 });
  } finally {
    queries.dispose();
  }
});

test("retrying a flag replaces its rejected draft and verifies an uncertain save without replaying it", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const operations = getWorkbenchOperations(queries);
  const writes: UpdateSettingsInput[] = [];
  let saved = initial;
  let cache = initial;
  const owner = createSettingsOperations({
    operations,
    read: () => cache,
    accept: (value) => {
      cache = value;
    },
    async update(patch) {
      writes.push(patch);
      if (writes.length <= 2) throw new Error("Save failed");
      saved = { ...saved, ...patch };
      if (writes.length === 4) throw new PstdioConnectionError(new Error("Response lost"));
      return saved;
    },
    reload: async () => saved,
  });
  const teams = { teams_enabled: true };
  const tokens = { machine_tokens_enabled: true };
  try {
    await expect(owner.saveFlags(tokens)).rejects.toThrow("Save failed");
    await expect(owner.saveFlags(teams)).rejects.toThrow("Save failed");
    await owner.saveFlags(teams);
    expect(operations.getSnapshot().recovery.map((entry) => entry.draft)).toEqual([tokens]);
    await expect(owner.saveFlags(tokens)).rejects.toThrow();
    await owner.saveFlags(tokens);
    expect(writes).toEqual([tokens, teams, teams, tokens]);
    expect(cache).toEqual({ ...initial, ...teams, ...tokens });
    expect(operations.getSnapshot().recovery).toEqual([]);
  } finally {
    queries.dispose();
  }
});

test("checking a lost response keeps the original unconfirmed and preserves the order of later toggles", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  let confirmed = initial;
  let saved = initial;
  const writes: UpdateSettingsInput[] = [];
  const check = Promise.withResolvers<Settings>();
  let checking = false;
  const owner = createSettingsOperations({
    operations: getWorkbenchOperations(queries),
    read: () => confirmed,
    accept: (value) => {
      confirmed = value;
    },
    async update(patch) {
      writes.push(patch);
      saved = { ...saved, ...patch };
      if (writes.length === 1) throw new PstdioConnectionError(new Error("Response lost"));
      return saved;
    },
    reload: async () => (checking ? check.promise : saved),
  });
  const enable = { notifications_enabled: true };
  const on = { machine_tokens_enabled: true };
  const off = { machine_tokens_enabled: false };
  try {
    const lost = owner.saveFlags(enable);
    const first = owner.saveFlags(on);
    await expect(lost).rejects.toThrow();
    checking = true;
    const second = owner.saveFlags(off);
    const preview = owner.pending();
    checking = false;
    check.resolve(saved);
    await Promise.all([first, second]);
    expect(writes).toEqual([enable, on, off]);
    expect(preview).toEqual(off);
    expect(confirmed).toEqual({ ...initial, ...enable });
  } finally {
    queries.dispose();
  }
});

test("retry reports a conflicting flag value after an acknowledged save could not be refreshed", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  let saved = initial;
  let cache = initial;
  let writes = 0;
  let reads = 0;
  const owner = createSettingsOperations({
    operations: getWorkbenchOperations(queries),
    read: () => cache,
    accept: (value) => {
      cache = value;
    },
    async update(patch) {
      writes++;
      saved = { ...saved, ...patch };
      return saved;
    },
    reload: async () => {
      if (++reads === 1) throw new Error("Refresh failed");
      return saved;
    },
  });
  const enable = { teams_enabled: true };
  try {
    await expect(owner.saveFlags(enable)).rejects.toThrow("Refresh failed");
    saved = initial;
    await expect(owner.saveFlags(enable)).rejects.toThrow("changed");
    expect(writes).toBe(1);
    expect(cache.teams_enabled).toBe(false);
    await owner.saveFlags(enable);
    expect(cache.teams_enabled).toBe(true);
    expect(writes).toBe(2);
  } finally {
    queries.dispose();
  }
});
