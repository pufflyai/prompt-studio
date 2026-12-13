import { expect, test } from "bun:test";
import { extensionContextApi, recordsContextData, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import type { RecordModelReadAt, RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import { extensionContextSurface } from "./context-surface";
import { createFunctionTable, importValue } from "./remote-values";
import { createSurfaceFacade, resolveSurfaceCall } from "./surface";

type Watch = ReturnType<RecordReadModels["watch"]>;
type Observer = Parameters<RecordReadModels["watch"]>[1];
const update: Parameters<Observer["next"]>[0] = {
  rows: [],
  at: "read-at" as RecordModelReadAt,
  observed: "position",
  seq: 7,
};
const request = { binding: "actual-host-binding", plan: "cards" } as Parameters<RecordReadModels["watch"]>[0];
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const surfaceModels = (methods: object, signal = new AbortController().signal) => {
  const context = {
    projectId: "project",
    [extensionContextApi]: recordsExtensionApi,
    storage: {
      records: { [recordsContextData]: { namespace: ["p", "e"], positionDevice: "device" }, readModels: methods },
    },
  };
  const surface = extensionContextSurface(context);
  return (
    createSurfaceFacade(
      surface,
      {},
      {
        signal,
        notify() {},
        call: async (path, args) => resolveSurfaceCall(context, surface, path, args, "async"),
      },
    ) as { storage: { records: { readModels: RecordReadModels } } }
  ).storage.records.readModels;
};

test("prepared close joins the first physical cleanup including its rejection", async () => {
  const table = createFunctionTable();
  const started = Promise.withResolvers<void>();
  const finishing = Promise.withResolvers<void>();
  let closes = 0;
  const models = surfaceModels({
    async prepare() {
      const handle = {
        binding: "actual-host-binding",
        fingerprint: "source-fingerprint",
        close() {
          closes++;
          started.resolve();
          return finishing.promise;
        },
      };
      return importValue(await table.exportValue(handle), (id, args) => table.call(id, () => args));
    },
  });
  try {
    const prepared = await models.prepare({ bundle: "cards" });
    expect([prepared.binding, prepared.fingerprint]).toEqual(["actual-host-binding", "source-fingerprint"]);
    const first = prepared.close();
    const second = prepared.close();
    void first.catch(() => {});
    void second.catch(() => {});
    expect(second).toBe(first);
    await started.promise;
    expect(closes).toBe(1);
    finishing.reject(new Error("owned close failed"));
    expect((await Promise.allSettled([first, second])).map((result) => result.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    await expect(prepared.close()).rejects.toThrow("owned close failed");
  } finally {
    finishing.resolve();
    table.clear();
  }
});

test("watch ready waits for the actual first next delivery and preserves its fields", async () => {
  let observer!: Observer;
  const ended = Promise.withResolvers<void>();
  const seen: unknown[] = [];
  const models = surfaceModels({
    watch(_input: unknown, supplied: Observer) {
      observer = supplied;
      return { ready: Promise.resolve(), closed: ended.promise, close: async () => ended.resolve() };
    },
  });
  const watch = models.watch(request, {
    next: (value) => {
      seen.push(value);
    },
    error: () => {},
  });
  let ready = false;
  void watch.ready.then(() => {
    ready = true;
  });
  try {
    await turn();
    expect(ready).toBe(false);
    observer.next(update);
    await watch.ready;
    expect(seen).toEqual([update]);
    observer.next({ ...update, seq: 8 });
    expect(seen).toHaveLength(2);
  } finally {
    await watch.close();
  }
});

test("watch close before host open gates delivery and joins held physical cleanup", async () => {
  const opening = Promise.withResolvers<Watch>();
  const ended = Promise.withResolvers<void>();
  const finishing = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let observer!: Observer;
  let supplied!: AbortSignal;
  let closes = 0;
  let deliveries = 0;
  const models = surfaceModels({
    watch(_input: unknown, next: Observer, options: { signal: AbortSignal }) {
      observer = next;
      supplied = options.signal;
      return opening.promise;
    },
  });
  const watch = models.watch(request, {
    next: () => {
      deliveries++;
    },
    error: () => {},
  });
  const close = watch.close();
  expect(watch.close()).toBe(close);
  void close.catch(() => {});
  await expect(watch.ready).rejects.toThrow();
  await turn();
  observer.next(update);
  expect(deliveries).toBe(0);
  expect(supplied.aborted).toBe(true);
  let closed = false;
  void close.then(() => {
    closed = true;
  });
  opening.resolve({
    ready: Promise.resolve(),
    closed: ended.promise,
    close: () => {
      closes++;
      started.resolve();
      return finishing.promise;
    },
  });
  try {
    await started.promise;
    expect(closed).toBe(false);
    expect(closes).toBe(1);
  } finally {
    finishing.resolve();
    ended.resolve();
    await close;
  }
  await watch.closed;
});

for (const stage of ["initial", "later", "observer", "transport"] as const) {
  test(`watch ${stage} failure is delivered once and drains remote cleanup`, async () => {
    const ready = Promise.withResolvers<void>();
    const ended = Promise.withResolvers<void>();
    let observer!: Observer;
    let closes = 0;
    const errors: unknown[] = [];
    const failure = new Error(`${stage} failed`);
    const models = surfaceModels({
      watch(_input: unknown, supplied: Observer) {
        observer = supplied;
        return {
          ready: ready.promise,
          closed: ended.promise,
          close: async () => {
            closes++;
            ended.resolve();
          },
        };
      },
    });
    const watch = models.watch(request, {
      next: () => {
        if (stage === "observer") throw failure;
      },
      error: (error) => {
        errors.push(error);
      },
    });
    void watch.ready.catch(() => {});
    void watch.closed.catch(() => {});
    await turn();
    if (stage === "initial") ready.reject(failure);
    else if (stage === "transport") ended.reject(failure);
    else if (stage === "observer") observer.next(update);
    else {
      observer.next(update);
      ready.resolve();
      await watch.ready;
      observer.error(failure);
      observer.error(failure);
    }
    await expect(watch.closed).rejects.toThrow(`${stage} failed`);
    expect(errors).toEqual([failure]);
    expect(closes).toBe(1);
    await expect(watch.close()).rejects.toThrow(`${stage} failed`);
  });
}

test("channel cancellation gates callbacks and reports cleanup failure without replacing cancellation", async () => {
  const controller = new AbortController();
  const ended = Promise.withResolvers<void>();
  let observer!: Observer;
  let seen = 0;
  const errors: unknown[] = [];
  const models = surfaceModels(
    {
      watch(_input: unknown, supplied: Observer) {
        observer = supplied;
        return {
          ready: Promise.resolve(),
          closed: ended.promise,
          close: async () => {
            ended.resolve();
            throw new Error("cleanup failed");
          },
        };
      },
    },
    controller.signal,
  );
  const watch = models.watch(request, {
    next: () => {
      seen++;
    },
    error: (error) => errors.push(error),
  });
  void watch.ready.catch(() => {});
  void watch.closed.catch(() => {});
  await turn();
  controller.abort(new Error("owner cancelled"));
  observer.next(update);
  await expect(watch.ready).rejects.toThrow("owner cancelled");
  await expect(watch.closed).rejects.toThrow("cleanup failed");
  expect(seen).toBe(0);
  expect(errors).toHaveLength(0);
});

test("host watch opening rejection rejects both public promises and reports once", async () => {
  const failure = new Error("host open failed");
  const errors: unknown[] = [];
  const watch = surfaceModels({ watch: () => Promise.reject(failure) }).watch(request, {
    next() {},
    error: (error) => {
      errors.push(error);
    },
  });
  await expect(watch.ready).rejects.toBe(failure);
  await expect(watch.closed).rejects.toBe(failure);
  expect(errors).toEqual([failure]);
});

test("an error observer exception is retained while physical watch cleanup still drains", async () => {
  let observer!: Observer;
  let closes = 0;
  const ended = Promise.withResolvers<void>();
  const failure = new Error("source failed");
  const delivery = new Error("error observer failed");
  const watch = surfaceModels({
    watch(_input: unknown, supplied: Observer) {
      observer = supplied;
      return {
        ready: Promise.resolve(),
        closed: ended.promise,
        close: async () => {
          closes++;
          ended.resolve();
        },
      };
    },
  }).watch(request, {
    next() {},
    error() {
      throw delivery;
    },
  });
  void watch.ready.catch(() => {});
  void watch.closed.catch(() => {});
  await turn();
  observer.error(failure);
  const result = await watch.closed.catch((error: unknown) => error);
  expect(result).toBeInstanceOf(AggregateError);
  expect((result as AggregateError).errors).toEqual([failure, delivery]);
  expect(closes).toBe(1);
});

test("async error observation joins closed after reentrant physical close without self-joining", async () => {
  const ended = Promise.withResolvers<void>();
  const report = Promise.withResolvers<void>();
  const reporting = Promise.withResolvers<void>();
  const sourceFailure = new Error("source failed");
  const observerFailure = new Error("async error observer failed");
  let observer!: Observer;
  let reports = 0;
  let physicalCloses = 0;
  let reportJob: Promise<void> | undefined;
  const watch = surfaceModels({
    watch(_input: unknown, supplied: Observer) {
      observer = supplied;
      return {
        ready: Promise.resolve(),
        closed: ended.promise,
        close: async () => {
          physicalCloses++;
          ended.resolve();
        },
      };
    },
  }).watch(request, {
    next() {},
    error() {
      reports++;
      reportJob = (async () => {
        await watch.close().catch(() => {});
        reporting.resolve();
        await report.promise;
        throw observerFailure;
      })();
      // The fixture owns the rejected result too, so the RED can assert adapter observation directly.
      void reportJob.catch(() => {});
      return reportJob;
    },
  });
  void watch.ready.catch(() => {});
  let settled = false;
  void watch.closed.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  try {
    await turn();
    observer.error(sourceFailure);
    await reporting.promise;
    expect(physicalCloses).toBe(1);
    expect(settled).toBe(false);
    report.resolve();
    const result = await watch.closed.catch((error: unknown) => error);
    expect(result).toBeInstanceOf(AggregateError);
    expect((result as AggregateError).errors).toEqual([sourceFailure, observerFailure]);
    expect(reports).toBe(1);
  } finally {
    report.resolve();
    await reportJob?.catch(() => {});
    await watch.close().catch(() => {});
  }
});

test("next returns its actual async delivery so callback owners retain reentry until completion", async () => {
  const release = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  let observer!: Observer;
  let completed = false;
  const watch = surfaceModels({
    watch(_input: unknown, supplied: Observer) {
      observer = supplied;
      return { ready: Promise.resolve(), closed: ended.promise, close: async () => ended.resolve() };
    },
  }).watch(request, {
    async next() {
      await release.promise;
      completed = true;
    },
    error() {},
  });
  void watch.ready.catch(() => {});
  try {
    await turn();
    const delivered = observer.next(update);
    expect(delivered).toBeInstanceOf(Promise);
    expect(completed).toBe(false);
    release.resolve();
    await delivered;
    await watch.ready;
    expect(completed).toBe(true);
  } finally {
    release.resolve();
    await watch.close();
  }
});
