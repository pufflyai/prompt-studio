import { chmod, mkdir, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const metadataSchema = z.object({
  version: z.literal(1),
  homeId: z.uuid(),
  homePath: z.string(),
  refs: z.record(z.uuid(), z.record(z.uuid(), z.number().int().min(1).max(65_536))),
});

export const openConnectionSecretMetadata = async (storageRoot: string) => {
  await mkdir(storageRoot, { recursive: true });
  const homePath = await realpath(storageRoot);
  const path = join(homePath, "connection-secret-keychain.json");
  let state: z.infer<typeof metadataSchema>;
  try {
    state = metadataSchema.parse(JSON.parse(await readFile(path, "utf8")));
    // A copy in another home must never adopt the source home's keychain identity.
    if (state.homePath !== homePath) state = { version: 1, homeId: crypto.randomUUID(), homePath, refs: {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    state = { version: 1, homeId: crypto.randomUUID(), homePath, refs: {} };
  }
  const save = async () => {
    const temporary = `${path}.${crypto.randomUUID()}.tmp`;
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(JSON.stringify(state));
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      await rename(temporary, path);
      await chmod(path, 0o600);
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    }
  };
  await save();
  return { state, save };
};

export type ConnectionSecretMetadata = Awaited<ReturnType<typeof openConnectionSecretMetadata>>;
