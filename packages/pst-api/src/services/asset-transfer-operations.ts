import type { AssetOwner } from "pstdio-api-contracts";
import { AssetTransferError } from "./asset-transfer-errors";

interface OperationQueue {
  owner: string;
  projectId: string;
  tail: Promise<void>;
  controllers: Set<AbortController>;
}

export const createAssetTransferOperations = () => {
  const queues = new Map<string, OperationQueue>();
  let closed = false;
  let closing: Promise<void> | undefined;
  const sweeps = new Map<string, { projectId: string; done: Promise<void> }>();
  const retiring = new Set<string>();
  const ownerKey = (owner: AssetOwner) => JSON.stringify([owner.workbenchId, owner.extensionId]);
  const queueFor = (owner: AssetOwner, operationId: string) => {
    const key = JSON.stringify([owner.workbenchId, owner.extensionId, operationId]);
    let queue = queues.get(key);
    if (!queue) {
      queue = { owner: ownerKey(owner), projectId: owner.workbenchId, tail: Promise.resolve(), controllers: new Set() };
      queues.set(key, queue);
    }
    return { key, queue };
  };
  const enqueue = <T>(key: string, queue: OperationQueue, action: () => Promise<T>) => {
    const sweep = sweeps.get(queue.owner)?.done;
    const result = queue.tail.then(() => sweep).then(action);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    queue.tail = tail;
    return result.finally(() => {
      if (queues.get(key) === queue && queue.tail === tail) queues.delete(key);
    });
  };
  const run = <T>(
    owner: AssetOwner,
    operationId: string,
    action: (signal: AbortSignal) => Promise<T>,
    requestSignal?: AbortSignal,
  ) => {
    if (closed || retiring.has(ownerKey(owner)))
      return Promise.reject<T>(new AssetTransferError("ASSET_TRANSFER_CANCELLED"));
    const { key, queue } = queueFor(owner, operationId);
    const controller = new AbortController();
    queue.controllers.add(controller);
    const signal = requestSignal ? AbortSignal.any([requestSignal, controller.signal]) : controller.signal;
    return enqueue(key, queue, async () => {
      signal.throwIfAborted();
      return action(signal);
    }).finally(() => queue.controllers.delete(controller));
  };
  const interrupt = <T>(owner: AssetOwner, operationId: string, action: () => Promise<T>) => {
    if (closed || retiring.has(ownerKey(owner)))
      return Promise.reject<T>(new AssetTransferError("ASSET_TRANSFER_CANCELLED"));
    const { key, queue } = queueFor(owner, operationId);
    for (const controller of queue.controllers) controller.abort(new AssetTransferError("ASSET_TRANSFER_CANCELLED"));
    return enqueue(key, queue, action);
  };
  const interruptProject = async (projectId: string, reason: unknown) => {
    const active = [...queues.values()].filter((queue) => queue.projectId === projectId);
    const collecting = [...sweeps.values()].filter((sweep) => sweep.projectId === projectId);
    for (const queue of active) for (const controller of queue.controllers) controller.abort(reason);
    await Promise.all([...active.map((queue) => queue.tail), ...collecting.map((sweep) => sweep.done)]);
  };
  const exclusively = async <T>(owner: AssetOwner, action: () => Promise<T>) => {
    const key = ownerKey(owner);
    const gate = Promise.withResolvers<void>();
    sweeps.set(key, { projectId: owner.workbenchId, done: gate.promise });
    try {
      return await action();
    } finally {
      sweeps.delete(key);
      gate.resolve();
    }
  };
  const pendingFor = (key: string) => [...queues.values()].filter((queue) => queue.owner === key);
  const collect = async <T>(owner: AssetOwner, action: () => Promise<T>) => {
    if (closed) throw new AssetTransferError("ASSET_TRANSFER_CANCELLED");
    const key = ownerKey(owner);
    if (sweeps.has(key) || pendingFor(key).length) return;
    return exclusively(owner, action);
  };
  const retire = async <T>(owner: AssetOwner, action: () => Promise<T>) => {
    const key = ownerKey(owner);
    while (sweeps.has(key)) await sweeps.get(key)!.done;
    if (closed) throw new AssetTransferError("ASSET_TRANSFER_CANCELLED");
    const pending = pendingFor(key).map(({ tail }) => tail);
    retiring.add(key);
    try {
      return await exclusively(owner, async () => {
        await Promise.all(pending);
        return action();
      });
    } finally {
      retiring.delete(key);
    }
  };
  return {
    run,
    interrupt,
    collect,
    retire,
    interruptProject,
    close(reason = new AssetTransferError("ASSET_TRANSFER_CANCELLED")) {
      if (closing) return closing;
      closed = true;
      closing = Promise.resolve().then(async () => {
        const active = [...queues.values()];
        for (const queue of active) for (const controller of queue.controllers) controller.abort(reason);
        await Promise.all([...active.map((queue) => queue.tail), ...[...sweeps.values()].map((sweep) => sweep.done)]);
      });
      return closing;
    },
  };
};
