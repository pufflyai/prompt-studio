import type { JsonObject, RecordModelReadAt, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import type { ReadModelEngine, Schema } from "pstdio-records";
import type { RecordModelBindingState as Binding, RecordModelEngineBinding } from "./read-model-binding";
import { qualifyRecordModelDeclaration } from "./read-model-declarations";
import { captureRecordModelInputs, type RecordModelInputSnapshot, recordModelStale } from "./read-model-inputs";
import { checkRecordModelRevision, checkRefreshDeclaration } from "./read-model-revisions";
import { RecordModelSourceContext } from "./read-model-source-context";
import type { RecordModelDeclarationSnapshot, RecordReadModelManagerInput } from "./read-model-types";
import { waitRecordModelTask } from "./read-model-wait";
import type { RecordsOwner } from "./types";

/** A preparation belongs to its binding/controller. Individual readers own only their wait. */
export class RecordModelPreparations {
  constructor(
    private readonly input: {
      manager: RecordReadModelManagerInput;
      owner: RecordsOwner;
      engine: ReadModelEngine;
      schema(): Schema;
      signal: AbortSignal;
      clock(): JsonObject;
      checkRevision(revision: JsonObject): void;
      track<T>(job: Promise<T>): Promise<T>;
    },
  ) {}

  async prepare(
    definition: RecordReadModelBundle,
    declaration: RecordModelDeclarationSnapshot,
    parameters: JsonObject,
    at: RecordModelReadAt | undefined,
    signal: AbortSignal,
    admit = true,
  ) {
    const { manager, owner, engine } = this.input;
    const sources = new RecordModelSourceContext({
      owner,
      definition,
      declaration,
      engine,
      schema: this.input.schema,
      signal,
      clock: this.input.clock,
      check: () => {
        manager.assertOwner(owner);
        checkRecordModelRevision(manager, owner, { runtime: declaration.revision, inputs: {} });
      },
    });
    let captured: RecordModelInputSnapshot | undefined;
    let closeJob: Promise<void> | undefined;
    const closeInputs = () => {
      closeJob ??= (async () => {
        const failures = (await Promise.allSettled([captured?.close(), sources.close()])).flatMap((result) =>
          result.status === "rejected" ? [result.reason] : [],
        );
        if (failures.length) throw new AggregateError(failures, "Model input context cleanup failed");
      })();
      return closeJob;
    };
    let core: RecordModelEngineBinding | undefined;
    try {
      captured = await captureRecordModelInputs({
        owner,
        bundle: definition,
        parameters,
        signal,
        port: manager.inputs,
        context: sources.context,
      });
      const inputs = { ...captured, close: closeInputs };
      const modelSources = sources.revision();
      const revision: JsonObject = {
        runtime: declaration.revision,
        inputs: inputs.revision,
        ...(Object.keys(modelSources).length ? { modelSources } : {}),
      };
      this.input.checkRevision(revision);
      core = await engine.prepareRevision(
        qualifyRecordModelDeclaration(owner.ownerId, this.input.schema(), definition),
        { parameters: inputs.parameters, at },
        { signal, admit },
      );
      signal.throwIfAborted();
      this.input.checkRevision(revision);
      return { core, inputs, context: sources.context, revision, generation: engine.sourceVersion() };
    } catch (error) {
      const cleanup = await Promise.allSettled([core?.close(), closeInputs()]);
      const failures = cleanup.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (failures.length) throw new AggregateError([error, ...failures], "Model preparation and cleanup failed");
      throw error;
    }
  }

  async refresh(binding: Binding, signal: AbortSignal) {
    if (!binding.refresh) {
      const { manager, owner, engine } = this.input;
      checkRefreshDeclaration(manager, owner, binding.declaration.revision);
      let changed = binding.current.generation !== engine.sourceVersion();
      try {
        this.input.checkRevision(binding.current.revision);
      } catch (error) {
        if (!recordModelStale(error)) throw error;
        changed = true;
      }
      if (!changed) return;
      const active = AbortSignal.any([this.input.signal, binding.lifetime.signal]);
      binding.refresh = this.input.track(
        (async () => {
          const next = await this.prepare(
            binding.definition,
            binding.declaration,
            binding.parameters,
            undefined,
            active,
            binding.admit,
          );
          const previous = binding.current;
          binding.current = next;
          const results = await Promise.allSettled([previous.core.close(), previous.inputs.close()]);
          const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
          if (failures.length) throw new AggregateError(failures, "Old model input cleanup failed");
        })().finally(() => {
          binding.refresh = undefined;
        }),
      );
    }
    await waitRecordModelTask(binding.refresh, signal);
  }
}
