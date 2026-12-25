import type { RuntimeActivitySummary } from "./routes";

// One per runtime. A session can take several database writes to appear in activity,
// whereas terminals and scheduled runs enter their registries synchronously.
export class RuntimeAdmission {
  #generation = 0;
  #closing = false;
  #pending = new Set<Promise<unknown>>();

  admit = () => {
    if (this.#closing) return false;
    this.#generation++;
    return true;
  };

  track =
    <Args extends unknown[], T>(start: (...args: Args) => Promise<T>) =>
    async (...args: Args) => {
      if (!this.admit()) throw new Error("Runtime is shutting down");
      const pending = start(...args);
      this.#pending.add(pending);
      try {
        return await pending;
      } finally {
        this.#pending.delete(pending);
      }
    };

  async shutdown(read: () => Promise<RuntimeActivitySummary>, force: boolean, confirmed: unknown) {
    while (!this.#closing) {
      if (this.#pending.size) {
        await Promise.allSettled(this.#pending);
        continue;
      }
      const generation = this.#generation;
      const activity = await read();
      // A new admission during an asynchronous scan invalidates even an empty result.
      if (generation !== this.#generation || this.#closing) continue;
      const groups = [activity.sessions, activity.terminals, activity.jobs];
      const confirmation = JSON.stringify([generation, ...groups.map((group) => group.map((item) => item.id).sort())]);
      if (!force && groups.some((group) => group.length) && confirmed !== confirmation) {
        return { state: "active" as const, activity, confirmation };
      }
      // No await between validating consent and closing admission. Keep it closed
      // throughout cancellation, including callbacks that would drain the queue.
      this.#closing = true;
      return { state: "accepted" as const, activity };
    }
    return { state: "closing" as const };
  }
}
