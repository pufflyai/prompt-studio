import { LocalOrderer, type Meta } from "pstdio-records";
import { createRecordsAssetReferences, RelayTransport } from "pstdio-records-sync";
import { createRecordsAssetTransport } from "../record-storage/asset-relay";
import { createRawRecordAssetStore } from "../record-storage/raw-assets";
import type { SpaceAssetsInput } from "./assets";
import type { SpaceHandle } from "./service";
import { awaitsRelay } from "./space-file";
import type { RecordsConnectInput, RecordsOwner, RecordsSpaceConnection } from "./types";

// A returning device already has a shared history even while waiting for
// the first v2 state. Local settlement would replace the base needed at adoption.
export const disconnectedOrderer = (meta: Meta) => (awaitsRelay(meta) ? null : new LocalOrderer());

/** A binding is retired before a replacement can use this file or finish one of its receipts. */
export const connectRecordsSpace = async (input: {
  options: RecordsConnectInput;
  handle: SpaceHandle;
  assets(owner: RecordsOwner): SpaceAssetsInput;
}) => {
  const { options, handle } = input;
  if (options.space?.type === "local-unclaimed") throw new Error("Unclaimed history cannot sync");
  if (options.syncSpace.projectId !== options.projectId) throw new Error("Records sync project mismatch");
  if ((options.space?.type === "private") !== (options.syncSpace.spaceOwner !== null))
    throw new Error("Records sync realm mismatch");
  if (options.space?.type === "private") {
    const pair = JSON.parse(options.space.userId) as unknown;
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((value) => typeof value !== "string" || !value) ||
      pair[1] !== options.syncSpace.spaceOwner
    )
      throw new Error("Records private origin/account mismatch");
  }
  options.signal?.throwIfAborted();
  await handle.connection?.disconnect();
  options.signal?.throwIfAborted();
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const references = createRecordsAssetReferences(handle.store);
  const provider = createRecordsAssetTransport({
    ...options,
    space: options.syncSpace,
    signal,
    references,
    local: (ownerId, request) =>
      createRawRecordAssetStore(
        input.assets({ projectId: options.projectId, space: options.space, ownerId, signal: request }),
        references,
        signal,
      ),
  });
  const transport = new RelayTransport(handle.replica, {
    ...options,
    space: options.syncSpace,
    signal,
    assets: provider,
  });
  const binding = { provider, signal };
  handle.assets = binding;
  const stopped = Promise.withResolvers<void>();
  void stopped.promise.catch(() => {});
  let disconnecting: Promise<void> | undefined;
  const stopChanges = handle.replica.on((event) => {
    if (signal.aborted || handle.assets !== binding) return;
    options.onStatusChange?.();
    options.onChange?.(event);
  });
  const disconnect = () => {
    if (disconnecting) return disconnecting;
    controller.abort(new Error("Records relay binding ended"));
    options.signal?.removeEventListener("abort", onAbort);
    if (handle.assets === binding) handle.assets = undefined;
    stopChanges();
    disconnecting = (async () => {
      const results = await Promise.allSettled([provider.close(), transport.disconnect()]);
      handle.disposers.delete(disconnect);
      if (handle.connection === connection) {
        handle.connection = undefined;
        handle.replica.orderer = disconnectedOrderer(handle.replica.meta());
      }
      const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (errors.length) throw new AggregateError(errors, "Records relay cleanup failed");
    })();
    void disconnecting.then(stopped.resolve, stopped.reject);
    return disconnecting;
  };
  const onAbort = () => {
    void disconnect().catch(options.onError ?? (() => {}));
  };
  const connection: RecordsSpaceConnection = {
    synchronize: () => transport.synchronize(),
    continueFromThisDevice: (id) => transport.continueFromThisDevice(id),
    buildLatestState: () => transport.buildLatestState(),
    status: () => transport.status(),
    disconnect,
    done: stopped.promise,
  };
  handle.connection = connection;
  handle.disposers.add(disconnect);
  options.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    signal.throwIfAborted();
    await transport.connect();
    signal.throwIfAborted();
    return connection;
  } catch (error) {
    await disconnect();
    throw error;
  }
};
