import { expect, test } from "bun:test";
import type { HistorySessionReads } from "../../../services/personal-history/session-reads";
import { createTestApp } from "../../../test-utils/create-test-app";

for (const path of ["", "/queued-messages", "/queued-follow-ups"]) {
  test(`session history ${path || "point"} HTTP reads join cancelled work before replying`, async () => {
    const handle = await createTestApp();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const controller = new AbortController();
    const reason = new Error("History request closed");
    const errors: Error[] = [];
    let observedSignal: AbortSignal | undefined;
    const history: HistorySessionReads = {
      async getSession(_id, _projectId, options) {
        if (path) return null;
        observedSignal = options?.signal;
        entered.resolve();
        await release.promise;
        options?.signal?.throwIfAborted();
        return null;
      },
      async queuedMessages(_id, _projectId, options) {
        observedSignal = options?.signal;
        entered.resolve();
        await release.promise;
        options?.signal?.throwIfAborted();
        return null;
      },
    };
    handle.deps.personalHistoryService.getSession = history.getSession;
    handle.deps.personalHistoryService.queuedMessages = history.queuedMessages;
    handle.app.onError((error, c) => {
      errors.push(error);
      return c.json({ error: "closed" }, 503);
    });
    let settled = false;
    const response = Promise.resolve(
      handle.app.request(`/v1/sessions/missing${path}`, { signal: controller.signal }),
    ).then((value) => {
      settled = true;
      return value;
    });
    try {
      await entered.promise;
      controller.abort(reason);
      await Bun.sleep(0);
      expect(settled).toBe(false);
      release.resolve();
      expect((await response).status).toBe(503);
      expect(observedSignal).toBe(controller.signal);
      expect(errors).toEqual([reason]);
    } finally {
      release.resolve();
      await response;
      await handle.close();
    }
  });
}
