import type { Json, JsonObject } from "../core/types";
import type { ModelContext } from "./bindings";
import type { ModelSelectedDescription } from "./engine-projection";
import { ReadModelError } from "./errors";
import type { ProfileWitness } from "./profile-layout";
import type { ModelSelectionResolver } from "./relation-types";
import type { ModelStorage } from "./storage";
import type { ModelTokens } from "./tokens";
import type { CompiledModel, ModelBundle, ModelPlan, ModelPredicate } from "./types";

const invalid = (message: string): never => {
  throw new ReadModelError("model_input_invalid", message);
};
export const validateModelSelections = (bundle: ModelBundle) => {
  for (const plan of Object.values(bundle.plans))
    for (const descriptor of Object.values(plan.parameters ?? {})) {
      if (descriptor.type !== "selection") continue;
      if (!bundle.models[descriptor.model] || !Array.isArray(descriptor.plans) || !descriptor.plans.length)
        invalid("A source selection needs named same-bundle source plans");
      for (const name of descriptor.plans) {
        const source = bundle.plans[name];
        if (
          !source ||
          source.model !== descriptor.model ||
          Object.values(source.parameters ?? {}).some((parameter) => parameter.type === "selection")
        )
          invalid("A source selection cannot recurse or change its declared model");
      }
    }
};

const sourceFields = (model: CompiledModel, predicate: ModelPredicate | undefined, parameter: string): string[] => {
  if (!predicate) return [];
  if ("all" in predicate || "any" in predicate)
    return ("all" in predicate ? predicate.all : predicate.any).flatMap((node) => sourceFields(model, node, parameter));
  if ("not" in predicate) return sourceFields(model, predicate.not, parameter);
  if ("relation" in predicate && predicate.selectionParameter === parameter)
    return [model.relations![predicate.relation].targetField];
  return [];
};
interface RelatedToken {
  source: string;
  profile?: ProfileWitness;
}

/** Sealed descriptions retain both original source lease and additional demanded join-field witnesses. */
export class ModelSelectionLinks {
  constructor(
    private readonly input: {
      tokens: ModelTokens;
      storage: ModelStorage;
      selected(token: string): {
        selected: ModelSelectedDescription;
        context: ModelContext;
        plan: ModelPlan;
        model: CompiledModel;
      };
    },
  ) {}

  private source(
    token: Json,
    model: CompiledModel,
    descriptor: Extract<NonNullable<ModelPlan["parameters"]>[string], { type: "selection" }>,
  ) {
    if (typeof token !== "string") invalid("Invalid sealed source selection");
    const source = this.input.selected(token as string);
    if (
      source.context.bundle.id !== model.context ||
      source.plan.model !== descriptor.model ||
      !descriptor.plans.includes(source.selected.plan)
    )
      invalid("Source selection belongs to another model, context or plan");
    return source;
  }

  async prepare(context: ModelContext, plan: ModelPlan, original: JsonObject, signal?: AbortSignal) {
    const args = { ...original };
    const witnesses: ProfileWitness[] = [];
    const model = context.bundle.models[plan.model];
    for (const [name, descriptor] of Object.entries(plan.parameters ?? {})) {
      if (descriptor.type !== "selection" || args[name] === undefined) continue;
      const source = this.source(args[name], model, descriptor);
      const fields = sourceFields(model, plan.where, name);
      if (!fields.length) invalid("A source-selection argument must be used by its declared relation");
      const needed = await this.input.storage.profiles.ensure(source.context.bundle, source.plan, fields, signal);
      this.source(args[name], model, descriptor);
      for (const field of new Set(fields)) this.input.storage.indexRelatedKey(needed.model, field);
      if (needed.witness) {
        this.input.storage.profiles.validate(needed.witness);
        witnesses.push(needed.witness);
      }
      args[name] = this.input.tokens.seal("relation-source", {
        source: args[name],
        ...(needed.witness ? { profile: needed.witness } : {}),
      });
    }
    return { args, witnesses };
  }

  readonly resolve: ModelSelectionResolver = (value, model, descriptor) => {
    if (typeof value !== "string") invalid("Invalid sealed source-selection reference");
    const wrapped = this.input.tokens.open<RelatedToken>("relation-source", value as string);
    const source = this.source(wrapped.source, model, descriptor);
    if (wrapped.profile) {
      const read = this.input.storage.profiles.read(wrapped.profile);
      return { model: read.model, plan: read.plan, args: source.selected.args };
    }
    return { model: source.model, plan: source.plan, args: source.selected.args };
  };

  check(model: CompiledModel, plan: ModelPlan, args: JsonObject) {
    for (const [name, descriptor] of Object.entries(plan.parameters ?? {}))
      if (descriptor.type === "selection" && args[name] !== undefined) this.resolve(args[name], model, descriptor);
  }
}
