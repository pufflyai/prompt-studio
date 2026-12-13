import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { requestHash } from "./identity";
import type { RecordModelSourceRef } from "./read-model-input-context";
import { recordModelError } from "./read-model-inputs";
import type { RecordModelDeclarationSnapshot } from "./read-model-types";

/** A definition leaf owns one kind; unrelated definitions cannot share its preparation or bound. */
export const recordModelSourceLayouts = (
  declaration: RecordModelDeclarationSnapshot,
  definition: RecordReadModelBundle,
) => {
  const layouts = new Map<string, { source: RecordModelSourceRef; bundle: RecordReadModelBundle }>();
  for (const descriptor of Object.values(definition.inputs ?? {})) {
    const source = descriptor.source;
    if (source === "parameter" || "setting" in source) continue;
    if (
      descriptor.type !== "array" ||
      typeof source.bundle !== "string" ||
      !source.bundle ||
      typeof source.plan !== "string" ||
      !source.plan ||
      !Number.isSafeInteger(source.limit) ||
      source.limit < 1 ||
      source.limit > 500
    )
      throw recordModelError("model_input_invalid", "A model source needs its exact bounded named leaf");
    const matches = declaration.bundles.filter((bundle) => bundle.id === source.bundle);
    const bundle = matches[0];
    const model = bundle?.models[source.model];
    const plan = bundle?.plans[source.plan];
    if (
      matches.length !== 1 ||
      !bundle ||
      !model ||
      !plan ||
      !Array.isArray(model.kinds) ||
      model.kinds.length !== 1 ||
      Object.keys(bundle.models).length !== 1 ||
      Object.keys(bundle.inputs ?? {}).length ||
      Object.values(bundle.plans).some((entry) => entry.model !== source.model) ||
      plan.model !== source.model ||
      Object.keys(plan.parameters ?? {}).length ||
      !plan.fields.includes(source.field) ||
      !model.fields[source.field]
    )
      throw recordModelError(
        "model_input_invalid",
        "A source needs one kind, one parameter-free model and named field plan",
      );
    const exact: RecordModelSourceRef = {
      bundle: source.bundle,
      model: source.model,
      plan: source.plan,
      field: source.field,
      limit: source.limit,
    };
    layouts.set(requestHash(exact), { source: exact, bundle });
  }
  return layouts;
};
