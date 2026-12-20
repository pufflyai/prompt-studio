import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import { dirname, join } from "node:path";
import { historicalExtensionId } from "pst-api-contracts/extension-host";
import type { AssetReference } from "pst-api-contracts/extension-kernel";
import { createAssetBytesStorage } from "pst-storage";
import { recoveryAssetValues, syncNativeDirectory } from "pstdio-records";
import { missingAssetBytes, recordAssetByteOwner } from "../record-storage/asset-identity";
import { assetsIn } from "./asset-references";
import { requestHash } from "./identity";
import type { RecordsOwner } from "./types";

function* references(path: string, filter?: string) {
  const seen = new Set<string>();
  for (const { owner, value } of recoveryAssetValues(path, filter)) {
    for (const asset of assetsIn(value)) {
      const key = requestHash([owner, asset.sha256, asset.byteLength]);
      if (seen.has(key)) continue;
      seen.add(key);
      yield { owner, asset, key };
    }
  }
}
const copy = async (file: string, asset: AssetReference, source: ReadableStream<Uint8Array>) => {
  const reader = source.getReader();
  try {
    const target = await open(file, "wx+", 0o600);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        await target.writeFile(value);
      }
      await target.sync();
      const digest = createHash("sha256");
      let size = 0;
      for await (const chunk of target.createReadStream({ start: 0, autoClose: false })) {
        digest.update(chunk);
        size += chunk.byteLength;
      }
      if (size !== asset.byteLength || digest.digest("hex") !== asset.sha256)
        throw new Error("Recovery asset verification failed");
    } finally {
      await target.close();
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

// Every generation owns its bytes independently of live cache eviction and other accounts.
export const captureRecoveryAssets = async (path: string, storageRoot: string, scope: RecordsOwner) => {
  const directory = `${path}.assets`;
  const storage = createAssetBytesStorage(storageRoot, historicalExtensionId);
  await mkdir(directory, { mode: 0o700 });
  for (const { owner, asset, key } of references(path)) {
    const address = recordAssetByteOwner({ ...scope, ownerId: owner });
    await copy(join(directory, key), asset, await storage.open(address, asset, scope.signal));
  }
  await syncNativeDirectory(directory);
  await syncNativeDirectory(dirname(directory));
};

export const restoreRecoveryAssets = async (path: string, storageRoot: string, projectId: string, filter?: string) => {
  const directory = `${path}.assets`;
  const storage = createAssetBytesStorage(storageRoot, historicalExtensionId);
  for (const { owner, asset, key } of references(path, filter)) {
    if (owner === "core") continue;
    const address = recordAssetByteOwner({ projectId, ownerId: owner });
    try {
      await storage.verify(address, asset);
      continue;
    } catch (error) {
      if (!missingAssetBytes(error)) throw error;
    }
    if (!(await lstat(directory)).isDirectory()) throw new Error("Invalid recovery asset directory");
    const source = await open(join(directory, key), constants.O_RDONLY | constants.O_NOFOLLOW);
    const operation = crypto.randomUUID();
    try {
      const stat = await source.stat();
      if (!stat.isFile() || stat.size !== asset.byteLength || stat.nlink !== 1)
        throw new Error("Invalid recovery asset");
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const { buffer, bytesRead } = await source.read(Buffer.alloc(64 * 1024));
          if (bytesRead) controller.enqueue(buffer.subarray(0, bytesRead));
          else controller.close();
        },
      });
      await storage.append(address, operation, 0, stream);
      await storage.publish(address, operation, asset);
    } finally {
      await source.close();
      await storage.removeTransfer(address, operation);
    }
  }
};
