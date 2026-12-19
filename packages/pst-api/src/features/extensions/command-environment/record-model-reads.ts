import type { RecordModelReadOptions, RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import type { InvocationScope } from "pstdio-extensions";

/** Invocation-owned reads drain independently of admitted writes that retain ctx.signal. */
export const createScopedRecordModelReads = (models: RecordReadModels, scope: InvocationScope) => {
  const lifetime = new AbortController();
  const signal = AbortSignal.any([scope.readSignal, lifetime.signal]);
  const jobs = new Set<Promise<unknown>>();
  const resources = new Set<{ close(): Promise<void> }>();
  const cleanup = new Set<Promise<void>>();
  const failures = new Set<unknown>();
  let closing: Promise<void> | undefined;

  const active = (options?: RecordModelReadOptions) => {
    const current = options?.signal ? AbortSignal.any([signal, options.signal]) : signal;
    current.throwIfAborted();
    return { signal: current };
  };
  const track = <T>(job: Promise<T>, signal: AbortSignal) => {
    jobs.add(job);
    void job.then(
      () => jobs.delete(job),
      (error) => {
        // Scope cancellation can precede this owner's disposer behind another cleanup phase.
        if (signal.aborted && error !== signal.reason) failures.add(error);
        jobs.delete(job);
      },
    );
    return job;
  };
  const own = (close: () => Promise<void>, closed?: Promise<void>) => {
    let task: Promise<void> | undefined;
    const resource = {
      close() {
        if (task) return task;
        task = Promise.resolve().then(close);
        cleanup.add(task);
        const complete = () => {
          resources.delete(resource);
          cleanup.delete(task!);
        };
        void task.then(complete, (error) => {
          failures.add(error);
          complete();
        });
        return task;
      },
    };
    resources.add(resource);
    if (closed)
      void closed.then(
        () => resources.delete(resource),
        (error) => {
          failures.add(error);
          resources.delete(resource);
        },
      );
    return resource;
  };

  const close = () => {
    if (closing) return closing;
    lifetime.abort(new DOMException("Invocation model reads closed", "AbortError"));
    closing = (async () => {
      for (const resource of resources) void resource.close().catch(() => {});
      await Promise.allSettled([...jobs]);
      // Preparations already in flight can return a handle while cancellation is settling.
      for (const resource of resources) void resource.close().catch(() => {});
      await Promise.allSettled([...cleanup]);
      if (failures.size) throw new AggregateError([...failures], "Model read cleanup failed");
    })();
    return closing;
  };
  scope.register(close);

  const api: RecordReadModels = {
    async prepare(input, options) {
      const current = active(options);
      return track(
        (async () => {
          const prepared = await models.prepare(input, current);
          const owned = own(() => prepared.close());
          if (current.signal.aborted) {
            await owned.close();
            current.signal.throwIfAborted();
          }
          return { ...prepared, close: owned.close };
        })(),
        current.signal,
      );
    },
    async select(input, options) {
      const current = active(options);
      return track(models.select(input, current), current.signal);
    },
    async project(input, options) {
      const current = active(options);
      return track(models.project(input, current), current.signal);
    },
    async summarize(input, options) {
      const current = active(options);
      return track(models.summarize(input, current), current.signal);
    },
    async validate(input, options) {
      const current = active(options);
      return track(models.validate(input, current), current.signal);
    },
    watch(input, observer, options) {
      const current = active(options);
      let stopped = false;
      const watch = models.watch(
        input,
        {
          next(update) {
            if (!stopped && !current.signal.aborted) observer.next(update);
          },
          error(error) {
            if (!stopped && !current.signal.aborted) observer.error(error);
          },
        },
        current,
      );
      const owned = own(() => watch.close(), watch.closed);
      return {
        ready: watch.ready,
        closed: watch.closed,
        close() {
          stopped = true;
          return owned.close();
        },
      };
    },
  };
  return api;
};
