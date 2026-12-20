import { afterAll, beforeAll, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionContextApi, recordsContextData, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createExtensionProcessEnvironment } from "../process-environment";
import { extensionContextSurface } from "./context-surface";
import { uncoveredContextFunctions } from "./context-surface-coverage";
import { backendWorkerCommand } from "./pool";
import { HANDLER_MARKER } from "./protocol";
import { startBackendWorker } from "./supervisor";

let root: string;
let entryPath: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "backend-record-models-"));
  entryPath = join(root, "extension.ts");
  await writeFile(
    entryPath,
    `export default {
    async read(ctx) {
      if (ctx.storage.records.projectId !== "project") throw new Error("Missing bound project");
      await ctx.sessions.actions.record({kind:"test",summary:"Record action"});
      if((await ctx.sessions.actions.recent("one"))[0]?.requestId!=="request") throw new Error("Missing session action");
      if(await ctx.storage.records.canMigrate()!==false) throw new Error("Missing migration eligibility");
      if(await ctx.storage.records.deletion("removed")!=="deleted") throw new Error("Missing deletion proof");
      const models = ctx.storage.records.readModels;
      const prepared = await models.prepare({bundle:"cards"});
      try {
        const selected = await models.select({binding:prepared.binding, plan:"cards"});
        const projected = await models.project({selection:selected.selection, limit:1});
        const summary = await models.summarize({selection:selected.selection, summary:"count"});
        await models.validate({at:projected.at});
        return {binding:prepared.binding, fingerprint:prepared.fingerprint, selected, projected, summary};
      } finally { await prepared.close(); }
    },
    async binding(ctx) {
      const prepared = await ctx.storage.records.readModels.prepare({bundle:"cards"});
      const first = prepared.close();
      const second = prepared.close();
      const results = await Promise.allSettled([first,second]);
      return {same:first===second, results:results.map(r=>r.status==='rejected' ? r.reason.message : r.status)};
    },
    async scopedWatch(ctx) {
      const seen=[];
      const watch = ctx.storage.records.readModels.watch({binding:"host-binding",plan:"cards"}, {
        async next(value) {
          await ctx.state.get("pause");
          const state = await ctx.state.get("continued");
          const setting = await ctx.settings.get("continued");
          seen.push({state,setting,seq:value.seq});
        }, error(error) { seen.push({error:error.message}); }
      });
      let failure=null;
      try { await watch.ready; } catch(error) { failure=error.message; }
      await ctx.state.set("scoped-result",{seen,failure});
      try { await watch.close(); } catch(error) { if(!failure) throw error; }
      return seen;
    },
    async reportingWatch(ctx) {
      let watch;
      watch = ctx.storage.records.readModels.watch({binding:"host-binding",plan:"cards"}, {
        next() {},
        async error() {
          try { await watch.close(); } catch {}
          const owner = await ctx.state.get("after-close");
          await ctx.state.set("reported",owner);
          throw new Error("async worker error observer failed");
        }
      });
      const ready = watch.ready.catch(error=>error.message);
      const closed = watch.closed.catch(error=>({errors:error.errors?.map(value=>value.message),message:error.message}));
      return {ready:await ready,closed:await closed};
    },
    async failedWatch(ctx) {
      const errors=[];
      const watch = ctx.storage.records.readModels.watch({binding:"host-binding",plan:"cards"}, {
        next() {}, error(error) { errors.push(error.message); }
      });
      const ready = watch.ready.then(()=>"ready",error=>error.message);
      const closed = watch.closed.then(()=>"closed",error=>error.message);
      return {ready:await ready,closed:await closed,errors};
    },
    async watch(ctx) {
      const seen=[]; const errors=[];
      const watch = ctx.storage.records.readModels.watch({binding:"host-binding",plan:"cards"}, {
        next(value) { seen.push(value); }, error(error) { errors.push(error.message); }
      });
      await watch.ready;
      await ctx.state.set("delivered", seen);
      await ctx.state.get("finish");
      await watch.close();
      return {seen,errors};
    }
  };`,
  );
});
afterAll(async () => {
  await rm(root, { force: true, recursive: true });
});

const withWorker = async <T>(
  models: object,
  state: object,
  run: (call: (name: string) => Promise<unknown>) => Promise<T>,
  settings: object = {},
) => {
  const context = {
    projectId: "project",
    [extensionContextApi]: recordsExtensionApi,
    sessions: {
      actions: {
        record: async (note: { summary: string }) => {
          if (note.summary !== "Record action") throw new Error("Missing action");
        },
        recent: async (id: string) => (id === "one" ? [{ requestId: "request" }] : []),
      },
    },
    storage: {
      records: {
        projectId: "project",
        canMigrate: async () => false,
        deletion: async (id: string) => (id === "removed" ? "deleted" : undefined),
        [recordsContextData]: { namespace: ["p", "e"], positionDevice: "device" },
        readModels: models,
      },
    },
    state,
    settings,
  };
  expect(uncoveredContextFunctions(context)).toEqual([]);
  const worker = await startBackendWorker({
    command: backendWorkerCommand(),
    env: createExtensionProcessEnvironment(),
    entryPath,
  });
  try {
    const definition = worker.definition as Record<string, { [HANDLER_MARKER]: string }>;
    return await run((name) =>
      worker.invoke({
        handlerId: definition[name]![HANDLER_MARKER],
        context,
        surface: extensionContextSurface(context),
        args: [],
      }),
    );
  } finally {
    await worker.stop();
  }
};

test("the actual worker uses the nested public models and preserves host binding/read tokens", async () => {
  const selected = { selection: "host-selection", at: "host-at", observed: "host-observed" };
  const projected = { rows: [{ id: "card", fields: { title: "Card" } }], at: selected.at, observed: selected.observed };
  const summary = { count: 1, groups: [], metrics: {}, at: selected.at, observed: selected.observed };
  const calls: unknown[] = [];
  let closed = 0;
  await withWorker(
    {
      prepare: async (input: unknown) => {
        calls.push(input);
        return {
          binding: "host-binding",
          fingerprint: "source-fingerprint",
          close: async () => {
            closed++;
          },
        };
      },
      select: async (input: unknown) => {
        calls.push(input);
        return selected;
      },
      project: async (input: unknown) => {
        calls.push(input);
        return projected;
      },
      summarize: async (input: unknown) => {
        calls.push(input);
        return summary;
      },
      validate: async (input: unknown) => {
        calls.push(input);
      },
    },
    {},
    async (call) => {
      expect(await call("read")).toEqual({
        binding: "host-binding",
        fingerprint: "source-fingerprint",
        selected,
        projected,
        summary,
      });
    },
  );
  expect(calls).toEqual([
    { bundle: "cards" },
    { binding: "host-binding", plan: "cards" },
    { selection: "host-selection", limit: 1 },
    { selection: "host-selection", summary: "count" },
    { at: "host-at" },
  ]);
  expect(closed).toBe(1);
});

test("actual worker concurrent prepared closes join one rejecting host cleanup", async () => {
  const entered = Promise.withResolvers<void>();
  const finishing = Promise.withResolvers<void>();
  let closes = 0;
  await withWorker(
    {
      prepare: async () => ({
        binding: "host-binding",
        fingerprint: "fingerprint",
        close: () => {
          closes++;
          entered.resolve();
          return finishing.promise;
        },
      }),
    },
    {},
    async (call) => {
      const result = call("binding");
      void result.catch(() => {});
      try {
        await entered.promise;
        expect(closes).toBe(1);
        finishing.reject(new Error("host cleanup failed"));
        expect(await result).toEqual({ same: true, results: ["host cleanup failed", "host cleanup failed"] });
      } finally {
        finishing.resolve();
      }
    },
  );
});

test("actual worker watch ready follows delivered next and drains its remote subscription", async () => {
  const opened = Promise.withResolvers<void>();
  const finished = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<unknown>();
  let observer!: { next(value: unknown): Promise<void> };
  let closes = 0;
  const first = { rows: [], at: "host-at", observed: "host-observed", seq: 3 };
  await withWorker(
    {
      watch(_input: unknown, supplied: typeof observer) {
        observer = supplied;
        opened.resolve();
        return {
          ready: Promise.resolve(),
          closed: ended.promise,
          close: async () => {
            closes++;
            ended.resolve();
          },
        };
      },
    },
    {
      set: async (_key: string, value: unknown) => delivered.resolve(value),
      get: () => finished.promise,
    },
    async (call) => {
      const result = call("watch");
      void result.catch(() => {});
      try {
        await opened.promise;
        await observer.next(first);
        expect(await delivered.promise).toEqual([first]);
        await observer.next({ ...first, seq: 4 });
        finished.resolve();
        expect(await result).toEqual({ seen: [first, { ...first, seq: 4 }], errors: [] });
        expect(closes).toBe(1);
      } finally {
        finished.resolve();
        ended.resolve();
      }
    },
  );
});

test("the actual worker reports an initial host watch failure once and drains its close", async () => {
  const failure = new Error("host watch failed");
  const ready = Promise.reject(failure);
  void ready.catch(() => {});
  const ended = Promise.withResolvers<void>();
  let closes = 0;
  await withWorker(
    {
      watch() {
        return {
          ready,
          closed: ended.promise,
          close: async () => {
            closes++;
            ended.resolve();
          },
        };
      },
    },
    {},
    async (call) => {
      expect(await call("failedWatch")).toEqual({
        ready: "host watch failed",
        closed: "host watch failed",
        errors: ["host watch failed"],
      });
    },
  );
  expect(closes).toBe(1);
});

test("an actual initial model callback retains its scoped host context through async state and settings reads", async () => {
  const context = new AsyncLocalStorage<string>();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  let closes = 0;
  const reported = Promise.withResolvers<unknown>();
  await withWorker(
    {
      watch(_input: unknown, observer: { next(update: unknown): Promise<void> }) {
        // Like the real initial model refresh, this callback inherits the original host-call context.
        void Promise.resolve()
          .then(() => observer.next({ rows: [], at: "host-at", observed: "position", seq: 11 }))
          .catch(() => {});
        return {
          ready: Promise.resolve(),
          closed: ended.promise,
          close: async () => {
            closes++;
            ended.resolve();
          },
        };
      },
    },
    {
      async get(key: string) {
        if (key === "pause") {
          entered.resolve();
          await release.promise;
          return null;
        }
        return context.getStore();
      },
      set: async (_key: string, value: unknown) => reported.resolve(value),
    },
    async (call) => {
      const result = context.run("owned-model-read", () => call("scopedWatch"));
      void result.catch(() => {});
      try {
        await entered.promise;
        await new Promise<void>((resolve) => setImmediate(resolve));
        await new Promise<void>((resolve) => setImmediate(resolve));
        release.resolve();
        expect(await reported.promise).toEqual({
          seen: [{ state: "owned-model-read", setting: "owned-model-read", seq: 11 }],
          failure: null,
        });
        expect(await result).toEqual([{ state: "owned-model-read", setting: "owned-model-read", seq: 11 }]);
        expect(closes).toBe(1);
      } finally {
        release.resolve();
        ended.resolve();
        await result.catch(() => {});
      }
    },
    { get: async () => context.getStore() },
  );
});

test("an actual async error observer may await physical close and keep its failure observable", async () => {
  const context = new AsyncLocalStorage<string>();
  const ended = Promise.withResolvers<void>();
  const seen: unknown[] = [];
  let closes = 0;
  await withWorker(
    {
      watch(_input: unknown, observer: { error(error: unknown): Promise<void> }) {
        void Promise.resolve()
          .then(() => observer.error(new Error("source failed")))
          .catch(() => {});
        return {
          ready: Promise.resolve(),
          closed: ended.promise,
          close: async () => {
            closes++;
            ended.resolve();
          },
        };
      },
    },
    {
      get: async () => context.getStore(),
      set: async (_key: string, value: unknown) => {
        seen.push(value);
      },
    },
    async (call) => {
      expect(await context.run("owned-error-read", () => call("reportingWatch"))).toEqual({
        ready: "source failed",
        closed: {
          errors: ["source failed", "async worker error observer failed"],
          message: "Read model watch and cleanup failed",
        },
      });
      expect(seen).toEqual(["owned-error-read"]);
      expect(closes).toBe(1);
    },
  );
});
