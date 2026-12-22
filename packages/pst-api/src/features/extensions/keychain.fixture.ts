import type { KeychainProvider } from "./keychain-connection-secret-store";
export const testKeychain = () => {
  const entries = new Map<string, string>();
  const writes: { service: string; name: string; value: string; persist?: "local" | "enterprise" }[] = [];
  const key = (input: { service: string; name: string }) => JSON.stringify([input.service, input.name]);
  const api: KeychainProvider = {
    get: async (input) => entries.get(key(input)) ?? null,
    set: async (input) => {
      if (Buffer.byteLength(input.value) > 2560) throw new Error("Credential exceeds Windows limit");
      writes.push(input);
      entries.set(key(input), input.value);
    },
    delete: async (input) => entries.delete(key(input)),
  };
  return { api, entries, writes };
};
