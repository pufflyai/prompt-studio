import { readFile } from "node:fs/promises";
import { drainLogWrites } from "pst-logging";

export const readLogEntries = async (path: string) => {
  await drainLogWrites();
  // A background phase can start appending a new line during the read.
  const lines = (await readFile(path, "utf8")).split("\n");
  return lines
    .slice(0, -1)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
};
