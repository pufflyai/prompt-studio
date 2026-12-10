import type { discoverRuntime, isRuntimePidAlive, RuntimeDescriptor, readRuntimeDescriptor } from "pstdio/runtime";

/** Announce an owned descriptor even when it first appears inside the readiness probe. */
export const createStartingRuntimeDiscovery = (input: {
  signal: AbortSignal;
  onStarting?: (descriptor: RuntimeDescriptor) => void;
  readRuntimeDescriptor: typeof readRuntimeDescriptor;
  discoverRuntime: typeof discoverRuntime;
  isRuntimePidAlive: typeof isRuntimePidAlive;
}) => {
  let announced = false;
  const announce = (candidate: RuntimeDescriptor | null, expected: Pick<RuntimeDescriptor, "pid" | "instanceId">) => {
    if (announced || candidate?.pid !== expected.pid || candidate.instanceId !== expected.instanceId) return;
    if (!input.isRuntimePidAlive(candidate.pid)) return;
    announced = true;
    input.onStarting?.(candidate);
  };
  return async (path: string, expectedRuntime?: Pick<RuntimeDescriptor, "pid" | "instanceId">) => {
    input.signal.throwIfAborted();
    if (expectedRuntime) announce(input.readRuntimeDescriptor(path), expectedRuntime);
    const discovery = await input.discoverRuntime(path, {
      signal: input.signal,
      ...(expectedRuntime ? { expectedRuntime } : {}),
    });
    input.signal.throwIfAborted();
    if (expectedRuntime && (discovery.state === "healthy" || discovery.state === "starting"))
      announce(discovery.descriptor, expectedRuntime);
    return discovery;
  };
};
