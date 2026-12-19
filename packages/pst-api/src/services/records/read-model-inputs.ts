import type { JsonObject, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { jsonSchema } from "pstdio-sync-contracts";
import type { RecordModelInputCaptureContext } from "./read-model-input-context";
import type { RecordsOwner } from "./types";

export interface RecordModelInputSnapshot {
  parameters: JsonObject;
  /** Scoped references/versions only; the engine seals this vector in the read token. */
  revision: JsonObject;
  close(): Promise<void>;
}
export interface RecordModelInputPort {
  capture(input: {
    owner: RecordsOwner;
    bundle: RecordReadModelBundle;
    parameters: JsonObject;
    context: RecordModelInputCaptureContext;
    signal?: AbortSignal;
  }): Promise<RecordModelInputSnapshot>;
  check(owner: RecordsOwner, revision: JsonObject): void;
  watch(
    owner: RecordsOwner,
    bundle: RecordReadModelBundle,
    changed: () => void,
    context: RecordModelInputCaptureContext,
  ): () => void;
}

export const recordModelError = (code: string, detail = code) =>
  Object.assign(new Error(`${code}: ${detail}`), { code });
export const recordModelStale = (error: unknown) =>
  !!error && typeof error === "object" && "code" in error && error.code === "model_read_stale";

const validateParameters = (bundle: RecordReadModelBundle, parameters: JsonObject, explicit: boolean) => {
  const declarations = bundle.inputs ?? {};
  for (const [name, value] of Object.entries(parameters)) {
    const descriptor = declarations[name];
    if (!descriptor || (explicit && descriptor.source !== "parameter"))
      throw recordModelError("model_input_invalid", `Undeclared caller model input: ${name}`);
    const type = Array.isArray(value) ? "array" : typeof value;
    if (value === null || type !== descriptor.type)
      throw recordModelError("model_input_invalid", `Invalid model input: ${name}`);
  }
  for (const [name, descriptor] of Object.entries(declarations)) {
    if (explicit && descriptor.source !== "parameter") continue;
    if (!descriptor.optional && !Object.hasOwn(parameters, name))
      throw recordModelError("model_input_invalid", `Missing model input: ${name}`);
  }
};

export const captureRecordModelInputs = async (input: {
  owner: RecordsOwner;
  bundle: RecordReadModelBundle;
  parameters?: JsonObject;
  signal?: AbortSignal;
  port?: RecordModelInputPort;
  context: RecordModelInputCaptureContext;
}) => {
  input.signal?.throwIfAborted();
  const parameters = structuredClone(jsonSchema.parse(input.parameters ?? {})) as JsonObject;
  validateParameters(input.bundle, parameters, true);
  const declarations = Object.entries(input.bundle.inputs ?? {});
  const settings = declarations.some(([, { source }]) => source !== "parameter" && "setting" in source);
  const modelParameters: JsonObject = {};
  for (const [name, descriptor] of declarations) {
    const source = descriptor.source;
    if (source === "parameter" || "setting" in source) continue;
    if (!source.bundle || !source.plan || descriptor.type !== "array")
      throw recordModelError("model_input_invalid", "A model input needs its exact bounded named leaf");
    const captured = await input.context.readModel(
      { ...source, bundle: source.bundle, plan: source.plan },
      { signal: input.signal },
    );
    modelParameters[name] = captured.values;
  }
  if (settings && !input.port)
    throw recordModelError("model_source_changed", "The declared setting owner is unavailable");
  const captured: RecordModelInputSnapshot = settings
    ? await input.port!.capture({ ...input, parameters: { ...parameters, ...modelParameters } })
    : { parameters, revision: {}, async close() {} };
  try {
    input.signal?.throwIfAborted();
    const assembled = { ...captured.parameters, ...modelParameters, ...parameters };
    validateParameters(input.bundle, assembled, false);
    const revision = structuredClone(jsonSchema.parse(captured.revision)) as JsonObject;
    if (
      !revision ||
      typeof revision !== "object" ||
      Array.isArray(revision) ||
      (settings && !Object.keys(revision).length)
    )
      throw recordModelError("model_source_changed", "External model inputs need their actual source revision");
    if (settings) input.port!.check(input.owner, revision);
    return { parameters: structuredClone(assembled), revision, close: () => captured.close() };
  } catch (error) {
    await captured.close();
    throw error;
  }
};
