import { mkdir, open, opendir, readFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { createAssetTransfersDBService } from "pstdio-db";
import type { createAssetBytesStorage } from "pstdio-storage";
import { z } from "zod";
import { writeDurableRecord } from "../lib/durable-record";
import { apiLogger } from "../lib/logger";

const receipt = z.strictObject({
  projectId: z.string().min(1),
  rows: z
    .array(
      z.strictObject({
        ownerId: z.number().int(),
        extensionId: z.string().min(1),
        operationId: z.string().min(1),
        digest: z.string().regex(/^[a-f0-9]{64}$/),
        removeVersion: z.boolean(),
      }),
    )
    .max(64),
});
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";
const syncDirectory = async (path: string) => {
  if (process.platform === "win32") return;
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
};

export const createAssetTransferProjectRemoval = (input: {
  root: string;
  projectExists(projectId: string): Promise<boolean>;
  transfers: Pick<ReturnType<typeof createAssetTransfersDBService>, "listProjectInstructionTransfers">;
  bytes: Pick<ReturnType<typeof createAssetBytesStorage>, "removeInstructionArtifacts">;
}) => {
  const root = resolve(input.root);
  const directory = (projectId: string) =>
    join(root, Buffer.from(z.string().min(1).parse(projectId)).toString("base64url"));
  const cleanReceipt = async (path: string, filename: string) => {
    const { projectId, rows } = receipt.parse(JSON.parse(await readFile(filename, "utf8")));
    if (directory(projectId) !== path) throw new Error("Instruction asset receipt does not match the project.");
    if (!(await input.projectExists(projectId))) {
      for (const row of rows) {
        const owner = { workbenchId: projectId, extensionId: row.extensionId };
        await input.bytes.removeInstructionArtifacts(
          owner,
          row.operationId,
          row.removeVersion ? row.digest : undefined,
        );
      }
    }
    await rm(filename);
  };
  const replay = async (path: string) => {
    try {
      for await (const entry of await opendir(path)) {
        if (entry.isFile() && /^\d+\.json$/.test(entry.name)) await cleanReceipt(path, join(path, entry.name));
      }
      await rm(path, { recursive: true, force: true });
    } catch (error) {
      if (!missing(error)) apiLogger.warn({ error }, "Instruction asset cleanup will retry at startup.");
    }
  };
  const prepare = async (projectId: string) => {
    const path = directory(projectId);
    // Any receipt for this still-live project is from a failed deletion. Recompute
    // against current transfer ownership before authorizing a new attempt.
    await rm(path, { recursive: true, force: true });
    let after: { ownerId: number; operationId: string } | undefined;
    for (let page = 0; ; page++) {
      const rows = await input.transfers.listProjectInstructionTransfers(projectId, after);
      if (!rows.length) break;
      if (!page) {
        await mkdir(path, { recursive: true, mode: 0o700 });
        for (let parent = root; ; parent = dirname(parent)) {
          await syncDirectory(parent);
          if (dirname(parent) === parent) break;
        }
      }
      await writeDurableRecord(join(path, `${page}.json`), JSON.stringify(receipt.parse({ projectId, rows })));
      after = rows.at(-1);
    }
    return () => replay(path);
  };
  const recover = async () => {
    const projects = await opendir(root).catch((error: unknown) => {
      if (!missing(error)) apiLogger.warn({ error }, "Could not open instruction asset cleanup receipts.");
    });
    if (!projects) return;
    for await (const project of projects) {
      if (project.isDirectory()) await replay(join(root, project.name));
    }
  };
  return { prepare, recover };
};
