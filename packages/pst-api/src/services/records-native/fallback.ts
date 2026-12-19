import { chmod, readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { syncNativeDirectory } from "pstdio-records";
import { type ConnectionSecretStore, validSecretRef } from "../../features/extensions/connection-secret-store";
import { writeNativePrivateFile } from "./private-file";

const removeIfPresent = async (path: string) => {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
};
const ownedTemporary = (ref: string, name: string) => {
  const prefix = `${ref}.secret.`;
  return name.startsWith(prefix) && name.endsWith(".tmp") && validSecretRef(name.slice(prefix.length, -4));
};

export const createNativeIssuerFallback = (storageRoot: string) => {
  const root = join(storageRoot, "native-issuer-secrets");
  const path = (ref: string) => {
    if (!validSecretRef(ref)) throw new Error("Invalid native issuer secret reference");
    return join(root, `${ref}.secret`);
  };
  return {
    async get(ref) {
      try {
        return await readFile(path(ref), "utf8");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async set(value, existing) {
      const ref = existing ?? crypto.randomUUID();
      // The durable writer must observe directory creation so it flushes the parent entry too.
      await writeNativePrivateFile(path(ref), value);
      await chmod(root, 0o700);
      await syncNativeDirectory(root);
      if ((await readFile(path(ref), "utf8")) !== value) throw new Error("Native fallback readback failed");
      return ref;
    },
    async delete(ref) {
      const final = path(ref);
      let names: string[];
      try {
        names = await readdir(root);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
        throw error;
      }
      // The owning allocation remains journaled until its final and interrupted secret files are gone.
      for (const name of names) if (ownedTemporary(ref, name)) await removeIfPresent(join(root, name));
      await removeIfPresent(final);
      await syncNativeDirectory(root);
    },
    async listRefs() {
      try {
        return (await readdir(root))
          .filter((name) => name.endsWith(".secret"))
          .map((name) => name.slice(0, -7))
          .filter(validSecretRef);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
    },
  } satisfies ConnectionSecretStore;
};
