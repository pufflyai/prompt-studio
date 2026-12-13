import type { RecordModelSelection, RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import type { RecordReadModelController } from "./read-model-controller";
import { recordModelStale } from "./read-model-inputs";
import type { RecordReadModelManagerInput } from "./read-model-types";
import type { RecordsOwner } from "./types";

/** One owned refresh plus a dirty bit; the last synchronous check precedes each complete delivery. */
export const watchRecordReadModel = (input: {
  owner: RecordsOwner;
  request: Parameters<RecordReadModels["watch"]>[0];
  observer: Parameters<RecordReadModels["watch"]>[1];
  signal?: AbortSignal;
  ready: () => Promise<RecordReadModelController>;
  ports: RecordReadModelManagerInput;
}) => {
  const ready = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  void ready.promise.catch(() => {});
  void closed.promise.catch(() => {});
  const lifetime = new AbortController();
  const signal = AbortSignal.any(
    [lifetime.signal, input.owner.signal, input.signal].filter((value): value is AbortSignal => !!value),
  );
  const request = structuredClone(input.request);
  let controller: RecordReadModelController | undefined;
  let binding: ReturnType<RecordReadModelController["borrow"]> | undefined;
  let task: Promise<void> | undefined;
  let started = false;
  let stopped = false;
  let finishing: Promise<void> | undefined;
  let dirty = true;
  let delivered = false;
  let seq = 0;
  const cleanup: (() => void)[] = [];
  const errors: unknown[] = [];

  const finish = () => {
    if (finishing) return finishing;
    finishing = (async () => {
      for (const close of cleanup.splice(0).reverse()) {
        try {
          close();
        } catch (error) {
          errors.push(error);
        }
      }
      try {
        await binding?.close();
      } catch (error) {
        errors.push(error);
      }
      if (errors.length) closed.reject(new AggregateError(errors, "Model watch cleanup failed"));
      else closed.resolve();
    })();
    return finishing;
  };

  const stop = (error?: unknown, report = false) => {
    if (stopped) return;
    stopped = true;
    lifetime.abort(error ?? new DOMException("Model watch closed", "AbortError"));
    if (!delivered) ready.reject(signal.reason);
    if (report) {
      try {
        input.observer.error(error);
      } catch (failure) {
        errors.push(failure);
      }
    }
    if (!task) void finish();
  };

  const deliver = (page: Awaited<ReturnType<RecordReadModelController["project"]>>) => {
    if (stopped || dirty) return;
    controller!.assertRead(input.owner, page.at, signal);
    input.observer.next({ ...page, seq: ++seq });
    if (!delivered) {
      delivered = true;
      ready.resolve();
    }
  };
  const read = async () => {
    while (dirty && !stopped) {
      dirty = false;
      try {
        const selected = await binding!.select({ plan: request.plan, args: request.args }, signal);
        const page = await controller!.project(
          input.owner,
          {
            selection: selected.selection as RecordModelSelection,
            fields: request.fields,
            limit: request.limit,
            offset: request.offset,
          },
          signal,
        );
        deliver(page);
      } catch (error) {
        if (stopped || signal.aborted) return;
        if (!recordModelStale(error)) throw error;
        dirty = true;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    }
  };

  const launch = (work: () => Promise<void>) => {
    task = work();
    void task.then(
      () => {
        task = undefined;
        if (stopped) void finish();
        else if (dirty && started) launch(read);
      },
      (error) => {
        task = undefined;
        if (stopped) void finish();
        else stop(error, !signal.aborted);
      },
    );
  };
  const wake = (error?: unknown) => {
    if (error) {
      stop(error, true);
      return;
    }
    if (stopped) return;
    dirty = true;
    if (started && !task) launch(read);
  };
  const abort = () => stop(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  cleanup.push(() => signal.removeEventListener("abort", abort));
  launch(async () => {
    signal.throwIfAborted();
    controller = await input.ready();
    signal.throwIfAborted();
    binding = controller.borrow(input.owner, request.binding);
    controller.track(closed.promise);
    const ownerClosed = () => stop(controller!.signal.reason);
    controller.signal.addEventListener("abort", ownerClosed, { once: true });
    cleanup.push(() => controller!.signal.removeEventListener("abort", ownerClosed));
    cleanup.push(controller.engine.onChange(wake));
    cleanup.push(input.ports.declarations.watch(input.owner, wake));
    const external = Object.values(binding.definition.inputs ?? {}).some(
      (descriptor) => descriptor.source !== "parameter",
    );
    if (external && input.ports.inputs)
      cleanup.push(input.ports.inputs.watch(input.owner, binding.definition, wake, binding.context));
    started = true;
  });
  return {
    ready: ready.promise,
    closed: closed.promise,
    async close() {
      stop();
      await closed.promise;
    },
  };
};
