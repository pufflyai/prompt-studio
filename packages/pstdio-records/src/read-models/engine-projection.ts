import type { SQLQueryBindings } from "bun:sqlite";
import type { JsonObject } from "../core/types";
import type { ModelContext } from "./bindings";
import { ReadModelError } from "./errors";
import type { ProfileWitness } from "./profile-layout";
import { type ModelProjectRequest, projectModelPage } from "./projection";
import { type ModelQuery, modelWindow } from "./query";
import { modelSourceRead, projectModelSource } from "./relation-project";
import type { ModelStorage } from "./storage";
import type { CompiledModel, ModelProjection } from "./types";

export interface ModelSelectedDescription {
  binding: string;
  plan: string;
  args: JsonObject;
  at: string;
  fingerprint: string;
  profile?: ProfileWitness;
}
export interface ModelCursorDescription {
  at: string;
  fingerprint: string;
  keys: SQLQueryBindings[];
  profile?: ProfileWitness;
}

/** Selected operations own additional lazy witnesses; adding one never refreshes the caller's source token. */
export const projectEngineSelection = async (input: {
  selected: ModelSelectedDescription;
  context: ModelContext;
  request: ModelProjectRequest;
  signal?: AbortSignal;
  storage: ModelStorage;
  query: ModelQuery;
  openCursor(value: string): ModelCursorDescription;
  sealCursor(value: ModelCursorDescription): string;
  check(): void;
  observe(): string | undefined;
}) => {
  const { selected, storage } = input;
  const original = input.context.bundle.definition.plans[selected.plan];
  const after = input.request.after ? input.openCursor(input.request.after) : undefined;
  if (after && (after.at !== selected.at || after.fingerprint !== selected.fingerprint))
    throw new ReadModelError("model_read_stale");
  if (after?.profile) storage.profiles.validate(after.profile);
  const { limit } = modelWindow({ limit: input.request.limit, offset: input.request.offset, after: after?.keys });
  const base = input.context.bundle.models[original.model];
  const fields = input.request.fields ?? original.fields;
  if (new Set(fields).size !== fields.length || fields.some((field) => !original.fields.includes(field)))
    throw new ReadModelError("model_input_invalid", "Projection fields are outside the declared plan");
  const local = fields.filter((field) => base.definition.fields[field].role === "projection");
  const indexed = fields.filter((field) => !local.includes(field));
  const needed = await storage.profiles.ensure(
    input.context.bundle,
    original,
    limit === 0 ? [] : indexed,
    input.signal,
    undefined,
    selected.args,
  );
  const check = () => {
    input.check();
    if (selected.profile) storage.profiles.validate(selected.profile);
    if (after?.profile) storage.profiles.validate(after.profile);
    if (needed.witness) storage.profiles.validate(needed.witness);
  };
  check();
  const release = storage.profiles.hold(needed.witness);
  try {
    const result = await projectModelPage({
      query: input.query,
      storage,
      model: needed.model,
      plan: needed.plan,
      args: selected.args,
      request: { ...input.request, fields: indexed },
      after: after?.keys,
      at: selected.at,
      signal: input.signal,
      check,
      observe: input.observe,
      cursor: (keys) =>
        input.sealCursor({
          at: selected.at,
          fingerprint: selected.fingerprint,
          keys,
          ...(needed.witness ? { profile: needed.witness } : {}),
        }),
    });
    if (local.length) {
      try {
        projectLocalFields(storage, base, result.page.rows, local, input.signal);
        check();
      } catch (error) {
        result.close();
        throw error;
      }
    }
    return {
      page: result.page,
      close() {
        try {
          result.close();
        } finally {
          release();
        }
      },
    };
  } catch (error) {
    release();
    throw error;
  }
};

// The selected IDs and source revision are checked on both sides of this synchronous read.
// Extract can also return private dependencies. Only copy the requested fields.
function projectLocalFields(
  storage: ModelStorage,
  base: CompiledModel,
  rows: readonly ModelProjection[],
  local: readonly string[],
  signal?: AbortSignal,
) {
  const read = modelSourceRead(storage.statements);
  for (const row of rows) {
    signal?.throwIfAborted();
    const source = read(row.id);
    if (!source || source.vdel || !base.definition.kinds.includes(source.kind))
      throw new ReadModelError("model_read_stale");
    const projected = projectModelSource(base, source, storage.statements, local);
    for (const field of local) if (Object.hasOwn(projected, field)) row.fields[field] = projected[field];
  }
}
