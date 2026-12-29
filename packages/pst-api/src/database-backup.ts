import { migrateBackup as convert } from "pst-db-migration/backup";
import { hashExtensionSource } from "pst-extensions/authoring";
import { assetBytePaths, resolveFileStoragePath } from "pst-storage";
import { createReleaseRelocator } from "./features/extensions/relocate-release";

export function migrateBackup(direction: "upgrade" | "rollback", input: string, output: string) {
  return convert(direction, input, output, {
    upload: resolveFileStoragePath,
    version: (root, owner, sha256) => assetBytePaths(root, owner).version(sha256),
    extensionHash: hashExtensionSource,
    relocateRelease: createReleaseRelocator(),
  });
}
