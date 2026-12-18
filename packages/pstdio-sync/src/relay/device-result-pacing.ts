// Two base64 layers plus signatures and encryption fit inside the relay's 64 KiB frame.
export const resultChunkBytes = 12 * 1024;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });

// Reserve room for control traffic within the relay's default 50 messages/s.
// A small burst lets the player load metadata and seek without an initial stall.
export const createDeviceResultPacer = (now = () => performance.now(), wait = sleep) => {
  const burst = 64;
  let tokens = burst;
  let last = now();
  return async (size: number, signal: AbortSignal) => {
    const cost = 1 + Math.ceil(size / resultChunkBytes); // challenge + result
    if (cost > burst) throw new Error("Device read exceeds the response burst");
    while (true) {
      signal.throwIfAborted();
      const time = now();
      tokens = Math.min(burst, tokens + (time - last) / 25);
      last = time;
      if (tokens >= cost) {
        tokens -= cost;
        return;
      }
      await wait(Math.ceil((cost - tokens) * 25), signal);
    }
  };
};
