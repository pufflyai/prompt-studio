import { Database } from "bun:sqlite";

/** Keep the inode until release: the OS relinquishes this lease on process death. */
export const acquireFolderLease = (path: string) => {
  let lease: Database | undefined;
  try {
    lease = new Database(path, { create: true });
    lease.exec("BEGIN IMMEDIATE");
  } catch (error) {
    lease?.close();
    if ((error as { code?: string }).code === "SQLITE_BUSY") return null;
    throw error;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lease!.close();
  };
};
