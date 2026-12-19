import type { RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import { RecordReadModelController } from "./read-model-controller";
import { ownRecordModelDeclarations } from "./read-model-declarations";
import { beginRecordModelInstallation, type RecordModelInstallationScope } from "./read-model-installation";
import {
  boundRecordModelOwner,
  type RecordModelDeclarationSnapshot,
  type RecordReadModelManagerInput,
} from "./read-model-types";
import { watchRecordReadModel } from "./read-model-watch";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

/** The admitted runtime owns declarations. This cache owns only compiled controllers and live resources. */
export const createRecordReadModelManager = (input: RecordReadModelManagerInput) => {
  const opened = new WeakMap<SpaceHandle, Map<string, Promise<RecordReadModelController>>>();
  const ready = async (owner: RecordsOwner, signal?: AbortSignal) => {
    input.assertOwner(owner);
    owner.signal?.throwIfAborted();
    signal?.throwIfAborted();
    const bound = boundRecordModelOwner(owner);
    const space = await input.open(bound);
    input.assertOwner(owner);
    owner.signal?.throwIfAborted();
    signal?.throwIfAborted();
    let owners = opened.get(space);
    if (!owners) {
      owners = new Map();
      opened.set(space, owners);
    }
    let controller = owners.get(owner.ownerId);
    if (!controller) {
      const current = new RecordReadModelController(input, bound, space);
      const dispose = async () => {
        try {
          await current.close();
        } finally {
          owners.delete(bound.ownerId);
          space.disposers.delete(dispose);
        }
      };
      space.disposers.add(dispose);
      controller = Promise.resolve(current);
      owners.set(bound.ownerId, controller);
    }
    const result = await controller;
    result.check(owner, signal);
    return result;
  };

  const forOwner = (original: RecordsOwner) => {
    const owner = { ...original, ...(original.space ? { space: { ...original.space } } : {}) };
    const api: RecordReadModels = {
      async prepare(request, options) {
        const value = structuredClone(request);
        const controller = await ready(owner, options?.signal);
        return controller.track(controller.prepare(owner, value, options?.signal));
      },
      async select(request, options) {
        const value = structuredClone(request);
        const controller = await ready(owner, options?.signal);
        return controller.track(controller.select(owner, value, options?.signal));
      },
      async project(request, options) {
        const value = structuredClone(request);
        const controller = await ready(owner, options?.signal);
        return controller.track(controller.project(owner, value, options?.signal));
      },
      async summarize(request, options) {
        const value = structuredClone(request);
        const controller = await ready(owner, options?.signal);
        return controller.track(controller.summarize(owner, value, options?.signal));
      },
      async validate(request, options) {
        const at = request.at;
        const controller = await ready(owner, options?.signal);
        await controller.track(controller.validate(owner, at, options?.signal));
      },
      watch(request, observer, options) {
        return watchRecordReadModel({
          owner,
          request,
          observer,
          signal: options?.signal,
          ready: () => ready(owner, options?.signal),
          ports: input,
        });
      },
    };
    return api;
  };

  return {
    forOwner,
    beginInstallation(scopes: readonly RecordModelInstallationScope[], options?: { signal?: AbortSignal }) {
      return beginRecordModelInstallation(input, scopes, ready, options);
    },
    async reconcileAdmitted(
      owner: RecordsOwner,
      capture?: () => Promise<RecordModelDeclarationSnapshot>,
      options?: { signal?: AbortSignal },
    ) {
      const controller = await ready(owner, options?.signal);
      const captured = await (capture ? capture() : input.declarations.capture(owner, options?.signal));
      let snapshot: RecordModelDeclarationSnapshot;
      try {
        snapshot = ownRecordModelDeclarations(captured);
      } catch (error) {
        await captured.close();
        throw error;
      }
      try {
        await controller.track(controller.reconcileDeclaration(owner, snapshot));
      } finally {
        await snapshot.close();
      }
    },
    /** Host-only: each call transfers its exact candidate snapshot lease to the prepared binding. */
    async prepareDeclared(
      owner: RecordsOwner,
      request: Parameters<RecordReadModels["prepare"]>[0],
      capture: () => Promise<RecordModelDeclarationSnapshot>,
      options?: { signal?: AbortSignal },
    ) {
      const value = structuredClone(request);
      const controller = await ready(owner, options?.signal);
      return controller.track(controller.prepare(owner, value, options?.signal, capture));
    },
    async assertPrepared(owner: RecordsOwner, binding: Parameters<RecordReadModels["select"]>[0]["binding"]) {
      const controller = await ready(owner);
      controller.assertPrepared(owner, binding);
    },
  };
};
