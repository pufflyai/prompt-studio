/** Each navigation catalog owns one cancellable idle prewarm. Foreground activity postpones it. */
export const idleWebviewWorkers = (
  start: (signal: AbortSignal) => Promise<unknown>,
  target: Window | undefined = globalThis.window,
) => {
  if (!target) return { dispose() {} };
  const controller = new AbortController();
  let idle: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const cancel = () => {
    if (idle !== undefined) target.cancelIdleCallback(idle);
    if (timer !== undefined) clearTimeout(timer);
  };
  const begin = () => {
    if (controller.signal.aborted || started || target.document.visibilityState === "hidden") return;
    started = true;
    void start(controller.signal).catch(() => undefined);
  };
  const schedule = () => {
    cancel();
    if (started || controller.signal.aborted) return;
    if (target.requestIdleCallback) idle = target.requestIdleCallback(begin);
    else timer = setTimeout(begin, 500);
  };
  target.addEventListener("pointerdown", schedule, true);
  target.addEventListener("keydown", schedule, true);
  target.document.addEventListener("visibilitychange", schedule);
  schedule();
  return {
    dispose() {
      cancel();
      controller.abort();
      target.removeEventListener("pointerdown", schedule, true);
      target.removeEventListener("keydown", schedule, true);
      target.document.removeEventListener("visibilitychange", schedule);
    },
  };
};

export const createNavigationWorkerWarmup = (start: (projectId: string, signal: AbortSignal) => Promise<unknown>) => {
  let key: string | undefined;
  let warmup: ReturnType<typeof idleWebviewWorkers> | undefined;
  const clear = () => {
    warmup?.dispose();
    warmup = undefined;
    key = undefined;
  };
  return {
    update(projectId: string, metadata: { navigationItems: unknown; views: unknown }) {
      const next = JSON.stringify([projectId, metadata.navigationItems, metadata.views]);
      if (next === key) return;
      clear();
      key = next;
      warmup = idleWebviewWorkers((signal) => start(projectId, signal));
    },
    clear,
  };
};
