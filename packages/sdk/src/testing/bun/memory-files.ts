import { recordFileGroup } from "pst-api-contracts/extension-host";
import type { ExtensionBlobRef, RecordFileScope, RecordFilesApi } from "pst-api-contracts/extension-kernel";

export const createMemoryFiles = () => {
  const groupKey = (scope?: RecordFileScope) => JSON.stringify(recordFileGroup(scope) ?? null);
  const files = new Map<string, { group: string; ref: ExtensionBlobRef; data: Uint8Array }>();
  const save = (
    id: string,
    input: Parameters<RecordFilesApi["put"]>[0],
    group: string,
    previous?: ExtensionBlobRef,
  ) => {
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
    files.set(id, { ref, data, group });
    return { ...ref };
  };
  const api: RecordFilesApi = {
    async put(input, scope) {
      return save(crypto.randomUUID(), input, groupKey(scope));
    },
    async update(id, input) {
      const previous = files.get(id);
      if (!previous) throw new Error(`File not found: ${id}`);
      return save(id, input, previous.group, previous.ref);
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
    async list(scope) {
      const key = groupKey(scope);
      return [...files.values()].filter((file) => file.group === key).map(({ ref }) => ({ ...ref }));
    },
    async delete(id) {
      files.delete(id);
    },
    urlFor: (id) => `memory://${id}`,
  };
  return api;
};
