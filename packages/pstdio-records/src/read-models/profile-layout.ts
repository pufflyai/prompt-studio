import { release, version } from "node:os";
import type { Json, JsonObject } from "../core/types";
import { ReadModelError } from "./errors";
import { modelOverlapFields } from "./membership-layout";
import { profileViewer } from "./profile-recipes";
import { modelPredicateTargets, modelRelationNodes } from "./relation-project";
import { modelPredicateFields } from "./sql";
import type { CompiledBundle, CompiledModel, ModelField, ModelOrder, ModelPlan, ModelSummaryDefinition } from "./types";
import { modelHash } from "./values";

export interface LocaleColumn {
  field: string;
  value: string;
  rank: string;
  key: string;
  dictionary: string;
  locale: string;
}
export interface ProfileSpec {
  logical: string;
  base: CompiledModel;
  fields: string[];
  members: string[];
  columns: LocaleColumn[];
  plan: ModelPlan;
  definition: CompiledModel["definition"];
}
export interface ProfileWitness {
  logical: string;
  model: string;
  stamp: number;
  dictionaries: { key: string; gen: string; health: number }[];
}

export const profileRuntime = () => ({
  bun: Bun.revision,
  icu: process.versions.icu ?? null,
  platform: process.platform,
  arch: process.arch,
  release: release(),
  version: version(),
});

export const profileDependencies = (model: CompiledModel, names: readonly string[]) => {
  const fields = new Set<string>();
  const visit = (field: string) => {
    if (fields.has(field)) return;
    if (!model.definition.fields[field]) throw new ReadModelError("model_input_invalid", "Unknown profile field");
    fields.add(field);
    for (const dependency of model.dependencies?.get(field) ?? []) visit(dependency);
  };
  names.forEach(visit);
  return [...fields].sort();
};

export const needsModelProfile = (model: CompiledModel, plan: ModelPlan, selected: readonly string[]) =>
  modelOverlapFields(plan.where).length > 0 ||
  plan.orderBy.some((order) => order.localeParameter !== undefined) ||
  profileDependencies(model, [
    ...selected,
    ...modelPredicateFields(plan.where, model),
    ...plan.orderBy.map((order) => order.field),
  ]).some((field) => model.deferred?.has(field));

const effectiveParameters = (model: CompiledModel, fields: readonly string[]) => {
  const result: JsonObject = {};
  for (const field of fields) {
    const recipe = model.definition.fields[field].derive;
    if (recipe?.kind === "enum") {
      const options = model.parameters?.[recipe.optionsParameter];
      result[recipe.optionsParameter] = Array.isArray(options)
        ? options.map((option) => (typeof option === "string" ? option : (option as JsonObject).value))
        : null;
    }
    if (recipe?.kind === "date") {
      const viewer = profileViewer(model.parameters ?? {}, recipe.viewerParameter, recipe.part);
      result[`${recipe.viewerParameter}:${recipe.part}`] =
        recipe.part === "text" ? { locale: viewer.locale, timeZone: viewer.timeZone } : { timeZone: viewer.timeZone };
    }
  }
  return result;
};

/** Only named operation dependencies enter the physical key; unrelated captured arguments stay in its read token. */
export const makeProfileSpec = (
  bundle: CompiledBundle,
  model: CompiledModel,
  plan: ModelPlan,
  selected: readonly string[],
  summary?: ModelSummaryDefinition,
): ProfileSpec => {
  const fields = profileDependencies(model, [
    ...selected,
    ...modelPredicateFields(plan.where, model),
    ...plan.orderBy.map((order) => order.field),
  ]);
  const descriptors: Record<string, ModelField> = Object.fromEntries(
    fields.map((field) => [field, model.definition.fields[field]]),
  );
  const columns: LocaleColumn[] = [];
  const orderBy: ModelOrder[] = [];
  for (const order of plan.orderBy) {
    if (order.localeParameter === undefined) {
      orderBy.push(order);
      continue;
    }
    const locale = model.parameters?.[order.localeParameter];
    if (typeof locale !== "string" || !locale)
      throw new ReadModelError("model_input_invalid", "A locale order needs its captured locale");
    const resolved = new Intl.Collator(locale, { numeric: true, sensitivity: "base" }).resolvedOptions();
    const recipe = Object.fromEntries(
      profileDependencies(model, [order.field]).map((field) => [field, model.definition.fields[field]]),
    );
    const dictionary = modelHash([
      bundle.owner,
      [...model.definition.kinds].sort(),
      recipe as unknown as Json,
      resolved as unknown as Json,
      profileRuntime(),
    ]);
    let prefix = `q${modelHash([order.field, columns.length]).slice(0, 20)}`;
    while (Object.keys(descriptors).some((field) => field.startsWith(prefix))) prefix += "x";
    const column = {
      field: order.field,
      value: `${prefix}v`,
      rank: `${prefix}n`,
      key: `${prefix}k`,
      dictionary,
      locale,
    };
    descriptors[column.value] = { type: "string", path: [] };
    descriptors[column.rank] = { type: "number", path: [] };
    descriptors[column.key] = { type: "string", role: "key", path: [] };
    columns.push(column);
    orderBy.push({ field: column.rank, direction: "asc" }, { field: column.key, direction: order.direction });
  }
  const definition = {
    kinds: model.definition.kinds,
    fields: descriptors,
    ...(model.definition.relations ? { relations: model.definition.relations } : {}),
  };
  // Membership selections already maintain tie order. A plain count needs
  // no other fields. Locale summaries must still validate a separate dictionary.
  const { summaries, ...sourcePlan } = plan;
  const members = modelOverlapFields(plan.where);
  const reuseCount = members.length > 0 && columns.length === 0;
  const reduction =
    summary ??
    (reuseCount ? Object.values(summaries ?? {}).find((entry) => Object.keys(entry).length === 0) : undefined);
  const lowered = { ...sourcePlan, orderBy, ...(reduction ? { summaries: { selected: reduction } } : {}) };
  const related = [
    ...new Set([
      ...modelPredicateTargets(model, plan.where),
      ...modelRelationNodes(model, fields).map((node) => model.relations![node.relation].target.id),
    ]),
  ].sort();
  const logical = modelHash([
    bundle.owner,
    definition as unknown as Json,
    lowered as unknown as Json,
    effectiveParameters(model, fields),
    columns.map((column) => column.dictionary),
    fields.some((field) => model.deferred?.has(field)) ? profileRuntime() : null,
    ...(related.length ? [["relation-dependencies-v1", model.id, related]] : []),
  ]);
  return { logical, base: model, fields, members, columns, plan: lowered, definition };
};

export const profileModel = (spec: ProfileSpec, generations: readonly string[]): CompiledModel => ({
  id: modelHash(["order-profile-v1", spec.logical, [...generations]]),
  name: spec.base.name,
  definition: spec.definition,
  fields: Object.keys(spec.definition.fields),
  parameters: spec.base.parameters,
  context: spec.base.context,
  relationBase: spec.base.id,
  relations: spec.base.relations,
  deferred: new Set(),
  members: spec.members,
  extract(value, selected, identity, related, lookup) {
    if (selected) return spec.base.extract(value, selected, identity, related, lookup);
    const fields = spec.base.extract(value, spec.fields, identity, related, lookup);
    for (const column of spec.columns) {
      const current = fields[column.field];
      if (typeof current === "string") fields[column.value] = current;
      fields[column.rank] = typeof current === "string" ? 0 : 1;
      fields[column.key] = "";
    }
    return fields;
  },
});
