import { rename } from "node:fs/promises";

const sharingRetryDelays = [10, 20, 40, 80, 160];

// Temporary Windows sharing workaround; see ADRs 0104 and 0182. Only the atomic rename can wait.
export const renameWithWindowsSharing = async (source: string, target: string, signal?: AbortSignal) => {
  let attempt = 0;
  while (true) {
    signal?.throwIfAborted();
    try {
      await rename(source, target);
      return;
    } catch (error) {
      const delay = sharingRetryDelays[attempt++];
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform !== "win32" || delay === undefined || !["EPERM", "EACCES", "EBUSY"].includes(code ?? "")) {
        throw error;
      }
      await Bun.sleep(delay);
    }
  }
};
