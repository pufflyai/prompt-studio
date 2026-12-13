import type { JsonObject, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import type { ModelBundle, ReadModelEngine } from "pstdio-records";
import { jsonSchema } from "pstdio-sync-contracts";
import type { MemoryRecordModelInputs } from "./memory-read-model-input-types";

export const memoryModelError = (code: string, detail = code) =>
  Object.assign(new Error(`${code}: ${detail}`), { code });

export const ownMemoryModelObject = (input: unknown) => {
  const parsed = structuredClone(jsonSchema.parse(input));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw memoryModelError("model_input_invalid", "Model inputs must be an object");
  return parsed;
};

const validateParameters = (definition: ModelBundle, parameters: JsonObject, explicit: boolean) => {
  const descriptors = definition.inputs ?? {};
  for (const [name, value] of Object.entries(parameters)) {
    const descriptor = descriptors[name];
    if (!descriptor || (explicit && descriptor.source !== "parameter"))
      throw memoryModelError("model_input_invalid", `Undeclared caller model input: ${name}`);
    if (value === null || (Array.isArray(value) ? "array" : typeof value) !== descriptor.type)
      throw memoryModelError("model_input_invalid", `Invalid model input: ${name}`);
  }
  for (const [name, descriptor] of Object.entries(descriptors)) {
    if (explicit && descriptor.source !== "parameter") continue;
    if (!descriptor.optional && !Object.hasOwn(parameters, name))
      throw memoryModelError("model_input_invalid", `Missing model input: ${name}`);
  }
};

/** Match the host's finite one-kind, parameter-free leaf admission before doing any preparation. */
const sourceLeaves = (definition: ModelBundle, bundles: ReadonlyMap<string, ModelBundle>) =>
  Object.entries(definition.inputs ?? {}).flatMap(([name, descriptor]) => {
    const source = descriptor.source;
    if (source === "parameter" || "setting" in source) return [];
    const leaf = source.bundle ? bundles.get(source.bundle) : undefined;
    const model = leaf?.models[source.model];
    const plan = source.plan ? leaf?.plans[source.plan] : undefined;
    if (
      descriptor.type !== "array" ||
      !leaf ||
      !model ||
      !plan ||
      model.kinds.length !== 1 ||
      Object.keys(leaf.models).length !== 1 ||
      Object.keys(leaf.inputs ?? {}).length ||
      Object.values(leaf.plans).some((entry) => entry.model !== source.model) ||
      plan.model !== source.model ||
      Object.keys(plan.parameters ?? {}).length ||
      !plan.fields.includes(source.field) ||
      !model.fields[source.field] ||
      !Number.isSafeInteger(source.limit) ||
      source.limit < 1 ||
      source.limit > 500
    )
      throw memoryModelError("model_input_invalid", "A source needs one kind and one parameter-free named leaf");
    return [{ name, source, leaf, plan: source.plan! }];
  });

export const validateMemoryModelSources = (bundles: ReadonlyMap<string, ModelBundle>) => {
  for (const definition of bundles.values()) sourceLeaves(definition, bundles);
};

export class MemoryModelInputCapture {
  constructor(
    private readonly input: {
      engine: ReadModelEngine;
      bundles: ReadonlyMap<string, ModelBundle>;
      publicBundles: ReadonlyMap<string, RecordReadModelBundle>;
      clock(): ReturnType<typeof ReadModelEngine.sourceClock>;
      port?: MemoryRecordModelInputs;
    },
  ) {}

  check(revision: JsonObject) {
    if (revision.clock) {
      const current = this.input.clock();
      const clock = revision.clock;
      if (
        !clock ||
        typeof clock !== "object" ||
        Array.isArray(clock) ||
        clock.instance !== current.instance ||
        clock.generation !== current.generation ||
        clock.epoch !== current.epoch ||
        clock.stateId !== current.stateId
      )
        throw memoryModelError("model_read_stale");
    }
    if (revision.settings) {
      const value = revision.settings;
      if (!this.input.port || !value || typeof value !== "object" || Array.isArray(value))
        throw memoryModelError("model_source_changed");
      this.input.port.check(value);
    }
  }

  async capture(definition: ModelBundle, explicit: JsonObject, signal: AbortSignal) {
    signal.throwIfAborted();
    const parameters = ownMemoryModelObject(explicit);
    validateParameters(definition, parameters, true);
    const leaves = sourceLeaves(definition, this.input.bundles);
    const settings = Object.values(definition.inputs ?? {}).some(
      ({ source }) => source !== "parameter" && "setting" in source,
    );
    const clock = this.input.clock();
    const revision: JsonObject = {};
    const prepared: JsonObject = {};
    const resources: (() => void | Promise<void>)[] = [];
    let closing: Promise<void> | undefined;
    const close = () => {
      closing ??= (async () => {
        const failures = (
          await Promise.allSettled(
            resources
              .splice(0)
              .reverse()
              .map((release) => Promise.resolve().then(release)),
          )
        ).flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
        if (failures.length) throw new AggregateError(failures, "Memory model input cleanup failed");
      })();
      return closing;
    };
    try {
      for (const { name, source, leaf, plan } of leaves) {
        signal.throwIfAborted();
        const binding = await this.input.engine.prepareRevision(leaf, {}, { signal, admit: false });
        resources.push(binding.close);
        const selected = await this.input.engine.select({ binding: binding.binding, plan }, { signal });
        const values = await this.input.engine.projectLeased(
          { selection: selected.selection, fields: [source.field], limit: source.limit },
          { signal },
        );
        resources.push(values.close);
        if (values.page.after) throw memoryModelError("model_input_invalid", "Definition source exceeds its bound");
        prepared[name] = values.page.rows.map((row) => row.fields[source.field] ?? null);
      }
      if (leaves.length) revision.clock = { ...clock };
      if (settings) {
        if (!this.input.port)
          throw memoryModelError("model_source_changed", "The declared setting owner is unavailable");
        const snapshot = await this.input.port.capture({
          bundle: structuredClone(this.input.publicBundles.get(definition.id)!),
          parameters: { ...parameters, ...prepared },
          signal,
        });
        resources.push(() => snapshot.close());
        const values = ownMemoryModelObject(snapshot.parameters);
        for (const key of Object.keys(values)) {
          const source = definition.inputs?.[key]?.source;
          if (!source || source === "parameter" || !("setting" in source))
            throw memoryModelError("model_input_invalid", "The setting owner returned an undeclared setting input");
        }
        Object.assign(prepared, values);
        revision.settings = ownMemoryModelObject(snapshot.revision);
        if (!Object.keys(revision.settings).length)
          throw memoryModelError("model_source_changed", "Settings need their actual source revision");
      }
      signal.throwIfAborted();
      this.check(revision);
      const assembled = { ...prepared, ...parameters };
      validateParameters(definition, assembled, false);
      return { parameters: assembled, revision, close };
    } catch (error) {
      try {
        await close();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], "Memory model input and cleanup failed");
      }
      throw error;
    }
  }
}
