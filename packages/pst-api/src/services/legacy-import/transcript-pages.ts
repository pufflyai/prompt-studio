import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { historyNamespace } from "../personal-history/log-files";
import type { HistoryPlan, HistoryRow } from "./private-history";

const linesSchema = z.array(z.string()).min(1);
const pageReader = (file: string) => {
  let digest: string | undefined;
  return async () => {
    const stats = await lstat(file);
    if (!stats.isFile() || stats.nlink !== 1) throw new Error("Invalid legacy transcript page");
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const contents = await handle.readFile();
      const hash = createHash("sha256").update(contents).digest("hex");
      if (digest && hash !== digest) throw new Error("Legacy transcript page changed during import");
      digest = hash;
      return linesSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(contents)));
    } finally {
      await handle.close();
    }
  };
};

export async function* legacyTranscriptPages(plan: HistoryPlan, row: HistoryRow, head: number) {
  let dir = plan.storageRoot;
  for (const part of ["personal-history", historyNamespace(plan), `${encodeURIComponent(row.id)}.pages`]) {
    dir = join(dir, part);
    if (!(await lstat(dir)).isDirectory()) throw new Error("Invalid legacy transcript page directory");
  }
  const pages = (await readdir(dir)).filter((name) => /^\d{16}\.json$/.test(name)).sort();
  let expected = pages[0] === "0000000000000000.json" ? 0 : 1;
  if (!head || !pages.length || pages.length !== head + 1 - expected)
    throw new Error("Incomplete legacy transcript pages");
  for (const name of pages) {
    if (Number(name.slice(0, 16)) !== expected++) throw new Error("Incomplete legacy transcript pages");
    const load = pageReader(join(dir, name));
    yield { lines: await load(), load };
  }
}
