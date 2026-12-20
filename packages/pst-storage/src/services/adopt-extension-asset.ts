import { createHash } from "node:crypto";
import { link, lstat, open, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Asset } from "pst-sync-contracts";
import { resolveFileStoragePath } from "../storage/paths";
import { ownedDirectory } from "./asset-directories";
import { openLocalFile } from "./local-version";

const syncDirectory = async (directory: string) => {
  if (process.platform === "win32") return;
  const handle = await open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
};

// The asset reader verifies the stream. Publish a separate mutable copy only after
// the last chunk verifies. An interrupted install may already own the final name.
export const adoptExtensionAsset = async (
  root: string,
  projectId: string,
  id: string,
  asset: Asset,
  source: () => Promise<ReadableStream<Uint8Array>>,
) => {
  const destination = resolveFileStoragePath(root, projectId, id);
  const directory = dirname(destination);
  await ownedDirectory(root, directory, true);
  const temporary = join(directory, `.adopt-${Buffer.from(id).toString("base64url")}.tmp`);
  await rm(temporary, { force: true });
  const existing = await lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing) {
    if (!existing.isFile() || existing.nlink !== 1) throw new Error("Invalid extension file destination");
    const stream = await openLocalFile(root, {
      id,
      project_id: projectId,
      storage_path: destination,
      size_bytes: asset.byteLength,
      hash: asset.sha256,
    });
    await stream.pipeTo(new WritableStream());
  } else {
    const output = await open(temporary, "wx", 0o600);
    try {
      try {
        const data = await source();
        const hash = createHash("sha256");
        await data.pipeTo(
          new WritableStream<Uint8Array>({
            write(chunk) {
              hash.update(chunk);
              return output.writeFile(chunk);
            },
          }),
        );
        if (hash.digest("hex") !== asset.sha256 || (await output.stat()).size !== asset.byteLength)
          throw new Error("Incomplete extension file");
        await output.sync();
      } finally {
        await output.close();
      }
      await link(temporary, destination);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  await syncDirectory(directory);
  return destination;
};
