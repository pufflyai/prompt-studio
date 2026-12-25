import type { JsonObject } from "../core/types";
import type { ModelContext } from "./bindings";
import type { ModelSelectedDescription } from "./engine-projection";
import { ReadModelError } from "./errors";
import type { ProfileWitness } from "./profile-layout";
import { type ModelQuery, modelArguments } from "./query";
import type { ModelSelectionLinks } from "./relation-selection";
import type { ModelStorage } from "./storage";
import type { ModelTokens } from "./tokens";
import type { ModelReadVersion } from "./types";
import { modelHash } from "./values";

/** Prepare demanded metadata outside Store, then validate the original binding and every source witness. */
export const selectEnginePlan = async (input: {
  context: ModelContext;
  request: { binding: string; plan: string; args?: JsonObject; at?: string };
  signal?: AbortSignal;
  storage: ModelStorage;
  related: ModelSelectionLinks;
  query: ModelQuery;
  tokens: ModelTokens;
  version(profiles: readonly ProfileWitness[]): ModelReadVersion;
  validate(at: string): void;
  check(): void;
  observe(): string | undefined;
}) => {
  const { context, request } = input;
  const plan = context.bundle.definition.plans[request.plan];
  if (!plan) throw new ReadModelError("model_input_invalid", "Undeclared model plan");
  const originalArgs = modelArguments(plan, request.args);
  const { args, witnesses } = await input.related.prepare(context, plan, originalArgs, input.signal);
  const needed = await input.storage.profiles.ensure(context.bundle, plan, [], input.signal, undefined, args);
  input.check();
  input.query.admit(needed.model, needed.plan, args);
  const at =
    request.at ?? input.tokens.seal("at", input.version([...witnesses, ...(needed.witness ? [needed.witness] : [])]));
  input.validate(at);
  const fingerprint = modelHash([context.bundle.id, request.plan, originalArgs]);
  const selection = input.tokens.seal("selection", {
    binding: request.binding,
    plan: request.plan,
    args,
    at,
    fingerprint,
    ...(needed.witness ? { profile: needed.witness } : {}),
  } satisfies ModelSelectedDescription);
  return { selection, at, observed: input.observe() };
};
