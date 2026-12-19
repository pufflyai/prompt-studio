import type { JsonObject, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import type { ReadModelEngine, Schema } from "pstdio-records";
import { requestHash } from "./identity";
import { qualifyRecordModelDeclaration } from "./read-model-declarations";
import type {
  RecordModelInputCaptureContext,
  RecordModelSourceRef,
  RecordModelSourceSnapshot,
} from "./read-model-input-context";
import { recordModelError } from "./read-model-inputs";
import { recordModelSourceLayouts } from "./read-model-source-layout";
import { recordModelSourceScope } from "./read-model-source-revision";
import type { RecordModelDeclarationSnapshot } from "./read-model-types";
import type { RecordsOwner } from "./types";

/** One preparation's source leases; every dependency is resolved in its original owned declaration. */
export class RecordModelSourceContext {
  readonly context: RecordModelInputCaptureContext;
  private readonly layouts: ReturnType<typeof recordModelSourceLayouts>;
  private readonly clock: JsonObject;
  private readonly sources = new Set<string>();
  private readonly resources = new Set<() => Promise<void>>();
  private readonly jobs = new Set<Promise<unknown>>();
  private closeJob?: Promise<void>;

  constructor(
    private readonly input: {
      owner: RecordsOwner;
      definition: RecordReadModelBundle;
      declaration: RecordModelDeclarationSnapshot;
      engine: ReadModelEngine;
      schema(): Schema;
      clock(): JsonObject;
      check(): void;
      signal: AbortSignal;
    },
  ) {
    this.layouts = recordModelSourceLayouts(input.declaration, input.definition);
    this.clock = structuredClone(input.clock());
    this.context = {
      runtimeRevision: structuredClone(input.declaration.revision),
      ...(input.declaration.settingsContext
        ? { settingsContext: structuredClone(input.declaration.settingsContext) }
        : {}),
      readModel: (source, options) => this.readModel(source, options?.signal),
    };
  }

  private check(signal?: AbortSignal) {
    if (this.closeJob) throw recordModelError("model_closed");
    this.input.signal.throwIfAborted();
    signal?.throwIfAborted();
    this.input.check();
    if (requestHash(this.clock) !== requestHash(this.input.clock())) throw recordModelError("model_read_stale");
  }

  private readModel(source: RecordModelSourceRef, signal?: AbortSignal) {
    this.check(signal);
    const layout = this.layouts.get(requestHash(source));
    if (!layout) throw recordModelError("model_input_invalid", "Source is outside the captured dependency DAG");
    const active = signal ? AbortSignal.any([this.input.signal, signal]) : this.input.signal;
    const job = this.read(layout, active);
    this.jobs.add(job);
    void job.then(
      () => this.jobs.delete(job),
      () => this.jobs.delete(job),
    );
    return job;
  }

  private async read(layout: { source: RecordModelSourceRef; bundle: RecordReadModelBundle }, signal: AbortSignal) {
    const { engine, owner } = this.input;
    let binding: Awaited<ReturnType<ReadModelEngine["prepareRevision"]>> | undefined;
    let values: Awaited<ReturnType<ReadModelEngine["projectLeased"]>> | undefined;
    let closeJob: Promise<void> | undefined;
    const close = () => {
      closeJob ??= (async () => {
        values?.close();
        const failures = (await Promise.allSettled([binding?.close()])).flatMap((result) =>
          result.status === "rejected" ? [result.reason] : [],
        );
        try {
          await engine.collectValues();
        } catch (error) {
          failures.push(error);
        }
        this.resources.delete(close);
        if (failures.length) throw new AggregateError(failures, "Model source lease cleanup failed");
      })();
      return closeJob;
    };
    try {
      this.check(signal);
      binding = await engine.prepareRevision(
        qualifyRecordModelDeclaration(owner.ownerId, this.input.schema(), layout.bundle),
        {},
        { signal, admit: false },
      );
      const selected = await engine.select({ binding: binding.binding, plan: layout.source.plan }, { signal });
      values = await engine.projectLeased(
        { selection: selected.selection, fields: [layout.source.field], limit: layout.source.limit },
        { signal },
      );
      if (values.page.after)
        throw recordModelError("model_input_invalid", "Definition source exceeds its declared bound");
      this.check(signal);
      const source = requestHash([this.input.declaration.revision, layout.source, layout.bundle]);
      this.sources.add(source);
      this.resources.add(close);
      return {
        values: values.page.rows.map((row) => row.fields[layout.source.field] ?? null),
        revision: { scope: recordModelSourceScope(owner), clock: structuredClone(this.clock), source },
        close,
      } satisfies RecordModelSourceSnapshot;
    } catch (error) {
      try {
        await close();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], "Model source and cleanup failed");
      }
      throw error;
    }
  }

  revision(): JsonObject {
    if (!this.sources.size) return {};
    return {
      scope: recordModelSourceScope(this.input.owner),
      clock: structuredClone(this.clock),
      sources: [...this.sources].sort(),
    };
  }

  close() {
    this.closeJob ??= Promise.resolve().then(async () => {
      await Promise.allSettled([...this.jobs]);
      const failures = (await Promise.allSettled([...this.resources].map((close) => close()))).flatMap((result) =>
        result.status === "rejected" ? [result.reason] : [],
      );
      if (failures.length) throw new AggregateError(failures, "Model source context cleanup failed");
    });
    return this.closeJob;
  }
}
