import { chmod, mkdir, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";

const metadataSchema = z.object({
  version: z.literal(1),
  homeId: z.uuid(),
  homePath: z.string(),
  refs: z.record(z.uuid(), z.record(z.uuid(), z.number().int().min(1).max(65_536))),
});

const syncNativeMetadataDirectory = async (path: string) => {
  if (process.platform === "win32") return;
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
};

export const openConnectionSecretMetadata = async (
  storageRoot: string,
  purpose: "connection" | "native-issuer" = "connection",
) => {
  const created = await mkdir(storageRoot, { recursive: true });
  const homePath = await realpath(storageRoot);
  const path = join(
    homePath,
    purpose === "connection" ? "connection-secret-keychain.json" : "native-issuer-keychain.json",
  );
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
      // Native Store refs may become durable immediately after this protected namespace is prepared.
      if (purpose === "native-issuer") {
        await syncNativeMetadataDirectory(homePath);
        if (created) {
          const stop = dirname(await realpath(created));
          for (let parent = dirname(homePath); ; parent = dirname(parent)) {
            await syncNativeMetadataDirectory(parent);
            if (parent === stop) break;
          }
        }
      }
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
