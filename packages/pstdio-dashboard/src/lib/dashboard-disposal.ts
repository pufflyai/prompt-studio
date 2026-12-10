import { releaseRuntimeCollections, retainRuntimeCollections } from "./sync/collections";

interface DashboardDisposal {
  connection: { baseUrl: string; token: string };
  detach: () => void;
  disposeWorkbench: () => Promise<void>;
}

export const createDashboardDisposal = (input: DashboardDisposal) => {
  // React's SyncProvider releases its own hold when detached. Required work still needs
  // queries and transports until it drains, including throughout explicit cleanup retries.
  retainRuntimeCollections(input.connection);
  let retiring = false;
  let pending: Promise<void> | undefined;
  return {
    isRetiring: () => retiring,
    dispose() {
      if (!retiring) {
        retiring = true;
        input.detach();
      }
      pending ??= (async () => {
        try {
          await input.disposeWorkbench();
        } catch (error) {
          if (error instanceof Error && "retryable" in error && error.retryable === true) pending = undefined;
          throw error;
        }
        // The hold is released once. A failed runtime retirement must not release a
        // replacement store created under the same connection on a later Retry.
        await releaseRuntimeCollections(input.connection);
      })();
      return pending;
    },
  };
};
