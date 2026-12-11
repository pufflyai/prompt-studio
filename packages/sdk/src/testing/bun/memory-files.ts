import type { ExtensionBlobRef, ExtensionBlobsApi } from "pstdio-api-contracts/extension-kernel";

export const createMemoryFiles = () => {
  const files = new Map<string, { ref: ExtensionBlobRef; data: Uint8Array }>();
  const save = (id: string, input: Parameters<ExtensionBlobsApi["put"]>[0], previous?: ExtensionBlobRef) => {
    const data = new Uint8Array(input.data).slice();
    const now = new Date().toISOString();
    const ref: ExtensionBlobRef = {
      id,
      name: input.name,
      mimeType: input.mimeType ?? null,
      size: data.byteLength,
      hash: null,
      url: `memory://${id}`,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    };
    files.set(id, { ref, data });
    return { ...ref };
  };
  const api: ExtensionBlobsApi = {
    async put(input) {
      return save(crypto.randomUUID(), input);
    },
    async update(id, input) {
      const previous = files.get(id);
      if (!previous) throw new Error(`File not found: ${id}`);
      return save(id, input, previous.ref);
    },
    async get(id) {
      const found = files.get(id);
      return found ? { ...found.ref } : undefined;
    },
    async getBytes(id) {
      const found = files.get(id);
      if (!found) throw new Error(`File not found: ${id}`);
      return found.data.slice();
    },
    async list() {
      return [...files.values()].map(({ ref }) => ({ ...ref }));
    },
    async delete(id) {
      files.delete(id);
    },
    urlFor: (id) => `memory://${id}`,
  };
  return api;
};
