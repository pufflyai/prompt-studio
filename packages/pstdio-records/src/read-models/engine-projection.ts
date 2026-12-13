import type { SQLQueryBindings } from "bun:sqlite";
import type { JsonObject } from "../core/types";
import type { ModelContext } from "./bindings";
import { ReadModelError } from "./errors";
import type { ProfileWitness } from "./profile-layout";
import { type ModelProjectRequest, projectModelPage } from "./projection";
import { type ModelQuery, modelWindow } from "./query";
import type { ModelStorage } from "./storage";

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
  const needed = await storage.profiles.ensure(
    input.context.bundle,
    original,
    limit === 0 ? [] : (input.request.fields ?? original.fields),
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
      request: input.request,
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
