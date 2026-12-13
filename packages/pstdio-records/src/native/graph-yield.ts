import { setImmediate } from "node:timers/promises";

/** Work/buffer cadence only. Neither value is an admission limit or history capacity. */
export const nativeGraphStructStride = 64;
export const nativeGraphLiveStride = 32_768;

export const yieldNativeGraph = async (signal: AbortSignal) => {
  signal.throwIfAborted();
  await setImmediate();
  signal.throwIfAborted();
};
