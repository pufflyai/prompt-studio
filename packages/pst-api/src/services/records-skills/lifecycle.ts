import { apiLogger } from "../../lib/logger";
import { clearSkillDiagnostics } from "./diagnostics";
import { loadSkillContext } from "./sources";
import type { RecordsSkillsInput, SkillContext } from "./types";
import { StaleRecordSkill } from "./values";

class SkillRefresh extends StaleRecordSkill {}

export const createSkillLifecycle = (input: RecordsSkillsInput) => {
  const contexts = new Map<string, SkillContext>();
  const active = new Map<AbortController, { projectId: string; work: Promise<unknown> }>();
  const callbacks = new Set<Promise<void>>();
  const listeners = new Map<string, Set<() => void>>();
  let closed = false;
  const notify = (projectId: string, callback: () => void | Promise<void>) => {
    const work = Promise.resolve()
      .then(callback)
      .catch((error) => {
        try {
          if (input.onError) {
            input.onError(error);
            return;
          }
        } catch (reportError) {
          apiLogger.error({ err: reportError, event: "skills.catalog_error.failed" }, "Skill error callback failed");
        }
        apiLogger.error(
          { err: error, event: "skills.catalog_change.failed", project_id: projectId },
          "Skill catalog change callback failed",
        );
      })
      .finally(() => callbacks.delete(work));
    callbacks.add(work);
  };
  const changed = (projectId: string) => {
    if (closed) return;
    for (const listener of listeners.get(projectId) ?? []) notify(projectId, listener);
    if (input.onChanged) notify(projectId, () => input.onChanged!(projectId));
  };
  const abort = (projectId?: string, refresh = false) => {
    const Interrupted = refresh ? SkillRefresh : StaleRecordSkill;
    for (const [controller, job] of active)
      if (projectId === undefined || job.projectId === projectId)
        controller.abort(new Interrupted("Skill contribution generation changed"));
  };
  const stopInvalidation = input.catalog.subscribeInvalidation((event) => {
    abort(event.projectId, ["webviews_built", "runtime_refresh", "project_workspace_changed"].includes(event.reason));
    const projects = event.projectId ? [event.projectId] : [...contexts.keys()];
    for (const projectId of projects) {
      contexts.delete(projectId);
      changed(projectId);
    }
  });
  const stopRecords = input.records.subscribeProjectChanges((event) => {
    const context = contexts.get(event.projectId);
    if (!context) return;
    const units = context.units.filter(
      (unit) =>
        unit.type === "records" &&
        (event.origin === "reset" || event.kinds.includes(`${unit.source.ownerId}/${unit.kind}`)),
    );
    if (units.length) {
      abort(event.projectId);
      for (const unit of units) clearSkillDiagnostics(input, context, unit);
      changed(event.projectId);
    } else if (event.kinds.includes("core/preference")) changed(event.projectId);
  });
  const run = <T>(projectId: string, operation: (context: SkillContext, signal: AbortSignal) => Promise<T>) => {
    if (closed) return Promise.reject<T>(new StaleRecordSkill("Skill catalog is closed"));
    const controller = new AbortController();
    const work = Promise.resolve()
      .then(async () => {
        controller.signal.throwIfAborted();
        const snapshot = await input.catalog.get(projectId);
        let context = contexts.get(projectId);
        if (!context || context.snapshot.generation !== snapshot.generation) {
          context = await loadSkillContext(input, projectId, controller.signal);
          controller.signal.throwIfAborted();
          contexts.set(projectId, context);
        }
        controller.signal.throwIfAborted();
        return operation(context, controller.signal);
      })
      .finally(() => active.delete(controller));
    active.set(controller, { projectId, work });
    return work;
  };
  return {
    run,
    // Provisioning consumes a complete list with no cursor or writes. Discard
    // partial output on a refresh and resolve all sources against one new snapshot.
    async list<T>(projectId: string, read: (context: SkillContext, signal: AbortSignal) => Promise<T>) {
      try {
        return await run(projectId, read);
      } catch (error) {
        if (closed || !(error instanceof SkillRefresh)) throw error;
        return run(projectId, read);
      }
    },
    async watch(projectId: string, listener: () => void) {
      await run(projectId, async () => {});
      const project = listeners.get(projectId) ?? new Set();
      listeners.set(projectId, project);
      project.add(listener);
      return () => {
        project.delete(listener);
        if (!project.size) listeners.delete(projectId);
      };
    },
    async close() {
      if (!closed) {
        closed = true;
        stopInvalidation();
        stopRecords();
        abort();
      }
      await Promise.allSettled([...active.values()].map((job) => job.work).concat([...callbacks]));
      listeners.clear();
      contexts.clear();
    },
  };
};
