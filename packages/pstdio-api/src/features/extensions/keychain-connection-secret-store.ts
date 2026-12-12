import { createHash } from "node:crypto";
import { z } from "zod";
import type { ConnectionSecretMetadata } from "./connection-secret-metadata";
import { type ConnectionSecretStore, validSecretRef } from "./connection-secret-store";

export interface KeychainProvider {
  get(input: { service: string; name: string }): Promise<string | null>;
  set(input: { service: string; name: string; value: string; persist?: "local" | "enterprise" }): Promise<void>;
  delete(input: { service: string; name: string }): Promise<boolean>;
}

const headSchema = z.object({
  version: z.literal(1),
  generation: z.uuid(),
  chunks: z.number().int().min(1).max(65_536),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});
type Head = z.infer<typeof headSchema>;
// Base64 keeps every credential ASCII, including when a UTF-8 character crosses a chunk boundary.
const CHUNK_BYTES = 1800;
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
class SecretDamagedError extends Error {}
const damaged = () => new SecretDamagedError("Secret damaged. Sign in again.");
const decodeChunk = (serialized: string | null) => {
  try {
    const value: unknown = JSON.parse(serialized ?? "null");
    if (typeof value !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw damaged();
    return Buffer.from(value, "base64");
  } catch {
    throw damaged();
  }
};

export const createKeychainConnectionSecretStore = (input: {
  provider: KeychainProvider;
  metadata: ConnectionSecretMetadata;
  purpose?: "connection" | "native-issuer";
}): ConnectionSecretStore => {
  const { provider, metadata } = input;
  const { state } = metadata;
  const entry = (ref: string) => ({
    service: "pstdio",
    name:
      input.purpose === "native-issuer" ? `${state.homeId}:records-native-issuer-v1:${ref}` : `${state.homeId}:${ref}`,
  });
  const checkRef = (ref: string) => {
    if (!validSecretRef(ref)) throw new Error("Invalid connection secret reference.");
  };
  const readHead = async (ref: string) => {
    const value = await provider.get(entry(ref));
    if (value === null) return null;
    try {
      return headSchema.parse(JSON.parse(value));
    } catch {
      throw damaged();
    }
  };
  const chunkEntry = (ref: string, generation: string, index: number) => entry(`${ref}#${generation}#${index}`);
  const readChunks = async (ref: string, head: Head) => {
    const chunks: Buffer[] = [];
    for (let index = 0; index < head.chunks; index++) {
      const value = await provider.get(chunkEntry(ref, head.generation, index));
      chunks.push(decodeChunk(value));
    }
    const bytes = Buffer.concat(chunks);
    if (hash(bytes) !== head.sha256) throw damaged();
    return bytes.toString("utf8");
  };
  const get = async (ref: string) => {
    checkRef(ref);
    const head = await readHead(ref);
    return head ? readChunks(ref, head) : null;
  };
  let queue = Promise.resolve<unknown>(undefined);
  const serialize = <T>(action: () => Promise<T>) => {
    const pending = queue.catch(() => {}).then(action);
    queue = pending;
    return pending;
  };
  const deleteGeneration = async (ref: string, generation: string, chunks: number) => {
    for (let index = 0; index < chunks; index++) await provider.delete(chunkEntry(ref, generation, index));
    delete state.refs[ref]?.[generation];
    await metadata.save();
  };
  const retireGenerations = async (ref: string, current: string) => {
    for (const [generation, chunks] of Object.entries(state.refs[ref] ?? {})) {
      if (generation !== current) await deleteGeneration(ref, generation, chunks);
    }
  };
  return {
    get: (ref) => serialize(() => get(ref)),
    set: (value, existingRef) =>
      serialize(async () => {
        const ref = existingRef ?? crypto.randomUUID();
        checkRef(ref);
        const bytes = Buffer.from(value, "utf8");
        const head: Head = {
          version: 1,
          generation: crypto.randomUUID(),
          chunks: Math.max(1, Math.ceil(bytes.length / CHUNK_BYTES)),
          sha256: hash(bytes),
        };
        headSchema.parse(head);
        const previous = await readHead(ref);
        const generations = state.refs[ref] ?? {};
        if (previous) generations[previous.generation] = previous.chunks;
        generations[head.generation] = head.chunks;
        state.refs[ref] = generations;
        // Journal names before creating entries because Bun.secrets cannot enumerate an orphan.
        await metadata.save();
        for (let index = 0; index < head.chunks; index++) {
          await provider.set({
            ...chunkEntry(ref, head.generation, index),
            // Bun treats an empty Windows credential as deletion. JSON keeps even an empty chunk nonempty.
            value: JSON.stringify(bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES).toString("base64")),
            persist: "local",
          });
        }
        if ((await readChunks(ref, head)) !== value) throw damaged();
        await provider.set({ ...entry(ref), value: JSON.stringify(head), persist: "local" });
        if ((await get(ref)) !== value) throw damaged();
        await retireGenerations(ref, head.generation);
        return ref;
      }),
    delete: (ref) =>
      serialize(async () => {
        checkRef(ref);
        // The local inventory is authoritative even when a head was damaged or never published.
        const generations = state.refs[ref] ?? {};
        await provider.delete(entry(ref));
        for (const [generation, chunks] of Object.entries(generations)) await deleteGeneration(ref, generation, chunks);
        delete state.refs[ref];
        await metadata.save();
      }),
    listRefs: () =>
      serialize(async () => {
        for (const ref of Object.keys(state.refs)) {
          try {
            const head = await readHead(ref);
            await retireGenerations(ref, head?.generation ?? "");
            if (!head) {
              delete state.refs[ref];
              await metadata.save();
            }
          } catch (error) {
            if (!(error instanceof SecretDamagedError)) throw error;
          }
        }
        return Object.keys(state.refs);
      }),
    status: async () => ({ mode: "keychain" }),
  };
};

export const probeKeychain = async (
  provider: KeychainProvider,
  homeId: string,
  purpose: "connection" | "native-issuer" = "connection",
) => {
  const entry = {
    service: "pstdio",
    name: purpose === "native-issuer" ? `${homeId}:records-native-issuer-v1:probe` : `${homeId}:probe`,
  };
  const value = crypto.randomUUID();
  try {
    await provider.set({ ...entry, value, persist: "local" });
    if ((await provider.get(entry)) !== value) throw new Error("Keychain probe readback failed.");
    await provider.delete(entry);
    if ((await provider.get(entry)) !== null) throw new Error("Keychain probe deletion failed.");
    return true;
  } catch {
    return false;
  } finally {
    await provider.delete(entry).catch(() => {});
  }
};
