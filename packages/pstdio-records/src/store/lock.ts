import { Database } from "bun:sqlite";

/** SQLite's OS lock releases on process death and works across PID namespaces. */
export const acquireWriter = (path: string) => {
  // Keep the inode permanently. Unlinking a lock file can admit two writers.
  const lock = new Database(`${path}.writer.sqlite`, { create: true });
  try {
    lock.exec("PRAGMA busy_timeout=0; BEGIN IMMEDIATE");
  } catch (cause) {
    lock.close();
    throw new Error(`Records file ${path} is already open`, { cause });
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    process.off("exit", release);
    lock.close();
  };
  process.once("exit", release);
  return release;
};
