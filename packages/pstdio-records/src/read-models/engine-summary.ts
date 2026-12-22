import type { ModelContext } from "./bindings";
import type { ModelSelectedDescription } from "./engine-projection";
import { ReadModelError } from "./errors";
import { modelPredicateFields } from "./sql";
import type { ModelStorage } from "./storage";
import type { ModelSummary } from "./summary";

/** A named summary acquires only its own additional date/metadata dependencies at the original read. */
export const summarizeEngineSelection = async (input: {
  selected: ModelSelectedDescription;
  context: ModelContext;
  name: string;
  storage: ModelStorage;
  summaries: ModelSummary;
  signal?: AbortSignal;
  check(): void;
  observe(): string | undefined;
}) => {
  const { selected, storage } = input;
  const plan = input.context.bundle.definition.plans[selected.plan];
  const definition = plan.summaries?.[input.name];
  if (!definition) throw new ReadModelError("model_input_invalid", "Undeclared model summary");
  const fields = [
    ...(definition.groupBy ?? []),
    ...Object.values(definition.metrics ?? {}).flatMap((metric) => [
      metric.field,
      ...modelPredicateFields(metric.when, input.context.bundle.models[plan.model]),
    ]),
    ...(definition.fingerprint ?? []),
  ];
  const needed = await storage.profiles.ensure(
    input.context.bundle,
    plan,
    fields,
    input.signal,
    definition,
    selected.args,
  );
  const check = () => {
    input.check();
    if (selected.profile) storage.profiles.validate(selected.profile);
    if (needed.witness) storage.profiles.validate(needed.witness);
  };
  check();
  const release = storage.profiles.hold(needed.witness);
  try {
    const result = await input.summaries.reduce(
      needed.model,
      needed.plan,
      selected.args,
      definition,
      check,
      selected.fingerprint,
    );
    check();
    return { ...result, at: selected.at, observed: input.observe() };
  } finally {
    release();
  }
};
