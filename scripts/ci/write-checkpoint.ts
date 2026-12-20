import { renameSync, rmSync, writeFileSync } from "node:fs";

// Never truncate the last complete checkpoint if the next one runs out of space.
export const writeCheckpoint = (path: string, contents: string) => {
  const pending = `${path}.${crypto.randomUUID()}.tmp`;
  try {
    writeFileSync(pending, contents, { flag: "wx" });
    renameSync(pending, path);
  } finally {
    rmSync(pending, { force: true });
  }
};
