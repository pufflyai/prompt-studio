import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JsonObject, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { ownerKey } from "./identity";
import type { RecordModelInputPort } from "./read-model-inputs";
import { recordModelError } from "./read-model-inputs";
import type { RecordModelDeclarationPort } from "./read-model-types";
import { createAppRecordsServices } from "./service";
import type { RecordsOwner } from "./types";

export const hostTaskModel: RecordReadModelBundle = {
  id: "tasks",
  version: 1,
  inputs: { statuses: { type: "array", source: "parameter" } },
  models: {
    task: {
      kinds: ["task"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        status: { type: "string", role: "key", path: ["status"] },
        position: { type: "string", role: "key", path: ["position"] },
        group: {
          type: "string",
          role: "key",
          derive: { kind: "enum", field: "status", optionsParameter: "statuses", mode: "group" },
        },
        points: { type: "number", path: ["points"] },
      },
    },
  },
  plans: {
    all: {
      model: "task",
      fields: ["logical", "status", "position", "points"],
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: {
        groups: {
          groupBy: ["group"],
          metrics: { sum: { operation: "sum", field: "points" } },
          fingerprint: ["status", "points"],
        },
      },
    },
  },
};

/** Real file-owned declaration bodies and SQLite-owned scoped revision references. */
export const readModelHostFixture = async (options: { externalInputs?: boolean; admitInitial?: boolean } = {}) => {
  const home = await mkdtemp(join(tmpdir(), "records-model-host-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  local.projects.create({ id: "q", name: "Other project" });
  await mkdir(join(home, "declarations"));
  const listeners = new Map<string, Set<() => void>>();
  const scope = (owner: RecordsOwner) => `${ownerKey(owner)}:${owner.ownerId}`;
  const key = (owner: RecordsOwner) => `test.models:${scope(owner)}`;
  const pointer = (owner: RecordsOwner) => local.meta.get(key(owner)) as { hash: string } | undefined;
  const adoptedKey = (owner: RecordsOwner) => `test.models.adopted:${scope(owner)}`;
  const adopted = (owner: RecordsOwner) => local.meta.get(adoptedKey(owner)) as { hash: string } | undefined;
  const candidateKey = (owner: RecordsOwner) => `test.models.candidate:${scope(owner)}`;
  const pending = (owner: RecordsOwner) =>
    local.meta.get(candidateKey(owner)) as { hash: string; token: string } | null;
  let beforeClose: (() => Promise<void>) | undefined;
  let afterInputRead: (() => Promise<void>) | undefined;
  let beforeInputClose: (() => Promise<void>) | undefined;
  const inputListeners = new Map<string, Set<() => void>>();
  const inputKey = (owner: RecordsOwner) => `test.model.inputs:${scope(owner)}`;
  const inputPointer = (owner: RecordsOwner) => local.meta.get(inputKey(owner)) as { hash: string } | undefined;
  const inputs: RecordModelInputPort = {
    async capture(input) {
      input.signal?.throwIfAborted();
      const current = inputPointer(input.owner);
      if (!current) throw recordModelError("model_source_changed", "Settings owner is unavailable");
      const handle = await open(join(home, "declarations", `${current.hash}.json`), "r");
      try {
        const bytes = await handle.readFile();
        if (createHash("sha256").update(bytes).digest("hex") !== current.hash) throw new Error("Input file mismatch");
        const parameters = { ...(JSON.parse(bytes.toString()) as JsonObject), ...input.parameters };
        await afterInputRead?.();
        return {
          parameters,
          revision: { scope: scope(input.owner), hash: current.hash },
          async close() {
            try {
              await beforeInputClose?.();
            } finally {
              await handle.close();
            }
          },
        };
      } catch (error) {
        await handle.close();
        throw error;
      }
    },
    check(owner, revision) {
      if (revision.scope !== scope(owner) || revision.hash !== inputPointer(owner)?.hash)
        throw recordModelError("model_read_stale");
    },
    watch(owner, _bundle, changed) {
      const id = scope(owner);
      let active = inputListeners.get(id);
      if (!active) {
        active = new Set();
        inputListeners.set(id, active);
      }
      active.add(changed);
      return () => {
        active.delete(changed);
        if (!active.size) inputListeners.delete(id);
      };
    },
  };
  const readDeclaration = async (
    owner: RecordsOwner,
    current: { hash: string },
    signal?: AbortSignal,
    candidate?: string,
  ) => {
    signal?.throwIfAborted();
    const handle = await open(join(home, "declarations", `${current.hash}.json`), "r");
    try {
      const bytes = await handle.readFile();
      if (createHash("sha256").update(bytes).digest("hex") !== current.hash)
        throw new Error("Declaration file mismatch");
      signal?.throwIfAborted();
      return {
        bundles: JSON.parse(bytes.toString()) as RecordReadModelBundle[],
        revision: { scope: scope(owner), hash: current.hash, ...(candidate ? { candidate } : {}) },
        async close() {
          await beforeClose?.();
          await handle.close();
        },
      };
    } catch (error) {
      await handle.close();
      throw error;
    }
  };
  const declarations: RecordModelDeclarationPort = {
    async capture(owner, signal) {
      const current = pointer(owner);
      if (!current) throw recordModelError("model_source_changed", "The owning declaration is unavailable");
      return readDeclaration(owner, current, signal);
    },
    check(owner, revision) {
      const candidate = pending(owner);
      const eligible = !!candidate && candidate.token === revision.candidate && candidate.hash === revision.hash;
      if (revision.scope !== scope(owner) || (revision.hash !== pointer(owner)?.hash && !eligible))
        throw recordModelError("model_read_stale");
    },
    checkAdmitted(owner, revision) {
      if (revision.scope !== scope(owner) || revision.hash !== adopted(owner)?.hash)
        throw recordModelError("model_source_changed", "The candidate is not internally adopted");
    },
    watch(owner, changed) {
      const id = scope(owner);
      let active = listeners.get(id);
      if (!active) {
        active = new Set();
        listeners.set(id, active);
      }
      active.add(changed);
      return () => {
        active.delete(changed);
        if (!active.size) listeners.delete(id);
      };
    },
  };
  const { records, core } = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    deviceId: "model-device",
    local,
    readModels: { declarations, ...(options.externalInputs ? { inputs } : {}) },
  });
  const owner: RecordsOwner = { projectId: "p", ownerId: "ext.models" };
  const configure = async (target: RecordsOwner = owner, bundles = [hostTaskModel]) => {
    const body = JSON.stringify(bundles);
    const hash = createHash("sha256").update(body).digest("hex");
    await writeFile(join(home, "declarations", `${hash}.json`), body);
    local.meta.set(key(target), { hash });
    local.meta.set(adoptedKey(target), { hash });
    await records.registerKinds({ ...target, kinds: { task: {} } });
    for (const listener of listeners.get(scope(target)) ?? []) listener();
  };
  if (options.admitInitial !== false) await configure();
  const seed = async (target: RecordsOwner, id: string, value: JsonObject) =>
    records.forOwner(target).commit({
      operationId: `seed:${id}`,
      edits: [{ id, kind: "task", replace: value }],
    });
  return {
    home,
    records,
    core,
    owner,
    local,
    configure,
    declarationFile(target: RecordsOwner = owner) {
      const current = pointer(target);
      if (!current) throw new Error("No admitted declaration file");
      return join(home, "declarations", `${current.hash}.json`);
    },
    async candidate(bundles: readonly RecordReadModelBundle[], target: RecordsOwner = owner) {
      const body = JSON.stringify(bundles);
      const hash = createHash("sha256").update(body).digest("hex");
      const token = randomUUID();
      await writeFile(join(home, "declarations", `${hash}.json`), body);
      local.meta.set(candidateKey(target), { hash, token });
      await records.registerKinds({ ...target, kinds: { task: {} } });
      const cancel = () => {
        if (pending(target)?.token === token) local.meta.remove(candidateKey(target));
      };
      return {
        capture: () => readDeclaration(target, { hash }, undefined, token),
        adopt() {
          if (pending(target)?.token !== token) throw new Error("Candidate ownership changed");
          local.meta.set(adoptedKey(target), { hash });
        },
        restore() {
          const previous = pointer(target);
          if (previous) local.meta.set(adoptedKey(target), previous);
          else local.meta.remove(adoptedKey(target));
        },
        publish() {
          if (pending(target)?.token !== token) throw new Error("Candidate ownership changed");
          local.meta.set(key(target), { hash });
          cancel();
          for (const listener of listeners.get(scope(target)) ?? []) listener();
        },
        cancel,
      };
    },
    async configureInputs(target: RecordsOwner, parameters: JsonObject) {
      const body = JSON.stringify(parameters);
      const hash = createHash("sha256").update(body).digest("hex");
      await writeFile(join(home, "declarations", `${hash}.json`), body);
      local.meta.set(inputKey(target), { hash });
      for (const listener of inputListeners.get(scope(target)) ?? []) listener();
    },
    seed,
    prepare: (target: RecordsOwner = owner) =>
      records.forReadModels(target).prepare({ bundle: "tasks", parameters: { statuses: ["todo", "done"] } }),
    delayDeclarationClose(callback?: () => Promise<void>) {
      beforeClose = callback;
    },
    delayInputCapture(callback?: () => Promise<void>) {
      afterInputRead = callback;
    },
    delayInputClose(callback?: () => Promise<void>) {
      beforeInputClose = callback;
    },
    async close() {
      beforeClose = undefined;
      beforeInputClose = undefined;
      afterInputRead = undefined;
      try {
        await records.close();
      } finally {
        connection.close();
        await rm(home, { recursive: true, force: true });
      }
    },
  };
};
