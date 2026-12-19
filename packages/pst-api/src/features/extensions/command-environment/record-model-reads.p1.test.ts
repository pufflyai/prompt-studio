import { expect, test } from "bun:test";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import type { RecordModelWindow, RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import {
  createInvocationScope,
  type HostCommandRunnerEnvironment,
  type RecordsCommandRunnerEnvironment,
} from "pstdio-extensions";
import { createAppRecordsBindings } from "../../../app-records-bindings";
import { hostTaskModel, readModelHostFixture } from "../../../services/records/read-models.fixture";
import { createWorkspaceContextFixture } from "../workspace-context.test-fixture";
import { createCommandEnvironment } from "./index";
import { createScopedRecordModelReads } from "./record-model-reads";

const isRecords = (environment: HostCommandRunnerEnvironment): environment is RecordsCommandRunnerEnvironment =>
  environment.extensionApiMode?.storage === "records";

const fixture = async (external = false) => {
  const f = await readModelHostFixture({ externalInputs: external });
  const host = await createWorkspaceContextFixture();
  try {
    const owner = { projectId: "project-1", ownerId: "example.context" };
    f.local.projects.create({ id: owner.projectId, name: "Project" });
    const bundle = structuredClone(hostTaskModel);
    if (external) {
      bundle.inputs = { statuses: { type: "array", source: { setting: "statuses" } } };
      await f.configureInputs(owner, { statuses: ["todo", "done"] });
    }
    await f.configure(owner, [bundle]);
    const snapshot = await host.deps.extensionRuntimeCatalog.get(owner.projectId);
    Object.assign(host.deps, createAppRecordsBindings({ records: f.records, core: f.core }), {
      extensionApiMode: recordsExtensionApi,
    });
    const environment = createCommandEnvironment(host.deps, snapshot.enabledSources, {
      project: { id: owner.projectId, name: "Project", shorthand: "P" },
      projectId: owner.projectId,
      extensionId: owner.ownerId,
      name: "context",
    });
    if (!isRecords(environment)) throw new Error("Records mode required");
    const warnings: string[] = [];
    const scope = createInvocationScope({
      logger: { info() {}, warn: (message) => warnings.push(message), error() {} },
    });
    return {
      f,
      scope,
      warnings,
      models: environment.withScope(scope).storage.records.readModels,
      prepare: () => ({ bundle: "tasks", ...(external ? {} : { parameters: { statuses: ["todo", "done"] } }) }),
      async close() {
        await scope.close();
        await host.cleanup();
        await f.close();
      },
    };
  } catch (error) {
    await Promise.allSettled([host.cleanup(), f.close()]);
    throw error;
  }
};

const finishedBeforeRelease = (work: Promise<unknown>) =>
  Promise.race([work.then(() => true), new Promise<boolean>((resolve) => setImmediate(() => resolve(false)))]);

test("invocation close retires unclosed model bindings and watches while preserving ctx.signal", async () => {
  const f = await fixture();
  const prepared = await f.models.prepare(f.prepare());
  const seen: unknown[] = [];
  const watch = f.models.watch(
    { binding: prepared.binding, plan: "all" },
    { next: (page) => seen.push(page), error() {} },
  );
  try {
    await watch.ready;
    await f.scope.close();
    expect(f.scope.signal.aborted).toBe(false);
    await expect(f.models.select({ binding: prepared.binding, plan: "all" })).rejects.toMatchObject({
      name: "AbortError",
    });
    await watch.closed;
    expect(seen).toHaveLength(1);
  } finally {
    await watch.close();
    await prepared.close();
    await f.close();
  }
});

test("invocation close drains preparation already reading a declared setting", async () => {
  const f = await fixture(true);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let inputClosed = 0;
  f.f.delayInputCapture(async () => {
    entered.resolve();
    await release.promise;
  });
  f.f.delayInputClose(async () => {
    inputClosed++;
  });
  const preparing = f.models.prepare(f.prepare());
  void preparing.catch(() => {});
  await entered.promise;
  const closing = f.scope.close();
  try {
    expect(await finishedBeforeRelease(closing)).toBe(false);
    release.resolve();
    await closing;
    await expect(preparing).rejects.toMatchObject({ name: "AbortError" });
    expect(inputClosed).toBe(1);
  } finally {
    release.resolve();
    await preparing.then(
      (prepared) => prepared.close(),
      () => {},
    );
    await f.close();
  }
});

test("invocation close joins a binding's explicit close while its source lease drains", async () => {
  const f = await fixture();
  const prepared = await f.models.prepare(f.prepare());
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.f.delayDeclarationClose(async () => {
    entered.resolve();
    await release.promise;
  });
  const explicit = prepared.close();
  await entered.promise;
  const closing = f.scope.close();
  try {
    expect(await finishedBeforeRelease(closing)).toBe(false);
  } finally {
    release.resolve();
    await explicit;
    await f.close();
  }
});

test("preparation cleanup failures stay observable when invocation close drains the pending read", async () => {
  const f = await fixture(true);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const failure = new Error("Input lease close failed");
  f.f.delayInputCapture(async () => {
    entered.resolve();
    await release.promise;
  });
  f.f.delayInputClose(async () => {
    throw failure;
  });
  const preparing = f.models.prepare(f.prepare());
  void preparing.catch(() => {});
  try {
    await entered.promise;
    const closing = f.scope.close();
    release.resolve();
    await closing;
    await expect(preparing).rejects.toBe(failure);
    expect(f.warnings).toHaveLength(1);
  } finally {
    release.resolve();
    await preparing.catch(() => {});
    await f.close();
  }
});

test("explicit watch close gates a callback already handed to the read owner", async () => {
  const f = await readModelHostFixture();
  const scope = createInvocationScope({ logger: { info() {}, warn() {}, error() {} } });
  const underlying = f.records.forReadModels(f.owner);
  let forward: Parameters<RecordReadModels["watch"]>[1] | undefined;
  const models = createScopedRecordModelReads(
    {
      ...underlying,
      watch(input, observer, options) {
        forward = observer;
        return underlying.watch(input, observer, options);
      },
    },
    scope,
  );
  const prepared = await models.prepare({ bundle: "tasks", parameters: { statuses: ["todo", "done"] } });
  const seen: (RecordModelWindow & { seq: number })[] = [];
  const watch = models.watch(
    { binding: prepared.binding, plan: "all" },
    { next: (page) => seen.push(page), error() {} },
  );
  try {
    await watch.ready;
    const closing = watch.close();
    forward!.next(seen[0]!);
    expect(seen).toHaveLength(1);
    await closing;
  } finally {
    await watch.close();
    await prepared.close();
    await scope.close();
    await f.close();
  }
});

test("preparation cleanup failures survive a later disposer delaying the model owner", async () => {
  const f = await fixture(true);
  const entered = Promise.withResolvers<void>();
  const releaseInput = Promise.withResolvers<void>();
  const releaseLater = Promise.withResolvers<void>();
  const failure = new Error("Input lease close failed behind another disposer");
  f.f.delayInputCapture(async () => {
    entered.resolve();
    await releaseInput.promise;
  });
  f.f.delayInputClose(async () => {
    throw failure;
  });
  const preparing = f.models.prepare(f.prepare());
  void preparing.catch(() => {});
  try {
    await entered.promise;
    f.scope.register(() => releaseLater.promise);
    const closing = f.scope.close();
    releaseInput.resolve();
    await expect(preparing).rejects.toBe(failure);
    releaseLater.resolve();
    await closing;
    expect(f.warnings).toHaveLength(1);
  } finally {
    releaseInput.resolve();
    releaseLater.resolve();
    await preparing.catch(() => {});
    await f.close();
  }
});
