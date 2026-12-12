import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { nativeAllocationSchema } from "./issuer-schema";
import { writeNativePrivateFile } from "./private-file";
import type { NativeIssuerAllocation } from "./types";

const schema = z.strictObject({ format: z.literal(1), entries: z.array(nativeAllocationSchema) });

/** Nonsecret allocation journal; it never contains protected key or graph bytes. */
export const openNativeIssuerInventory = async (storageRoot: string) => {
  const path = join(storageRoot, "native-issuer-inventory.json");
  const entries = new Map<string, NativeIssuerAllocation>();
  try {
    const stored = schema.parse(JSON.parse(await readFile(path, "utf8")));
    for (const entry of stored.entries) {
      if (entries.has(entry.ref.secretRef)) throw new Error("Duplicate native issuer inventory reference");
      entries.set(entry.ref.secretRef, entry);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  let tail = Promise.resolve();
  const save = (signal?: AbortSignal) => {
    const pending = tail
      .catch(() => {})
      .then(() => {
        const value = schema.parse({ format: 1, entries: [...entries.values()] });
        return writeNativePrivateFile(path, JSON.stringify(value), signal);
      });
    tail = pending;
    return pending;
  };
  return { entries, save };
};

export type NativeIssuerInventory = Awaited<ReturnType<typeof openNativeIssuerInventory>>;
