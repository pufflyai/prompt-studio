import { withRuntimeOperationOrigin } from "pst-diagnostics";

const FIRST_PASS_DELAY_MS = 60_000;
const CHECK_INTERVAL_MS = 5 * 60_000;

export const scheduleCleanup = (
  isQuiet: () => boolean,
  onError: (error: unknown) => void,
  cleanup: (stopped: () => boolean) => Promise<void>,
) => {
  let stopped = false;
  let running: Promise<unknown> | undefined;
  const interrupted = () => stopped || !isQuiet();
  const pass = () => {
    if (interrupted()) return;
    running ??= withRuntimeOperationOrigin({ kind: "background", name: "database.dead-row-cleanup" }, async () => {
      await cleanup(interrupted);
    })
      .catch((error) => onError(error))
      .finally(() => {
        running = undefined;
      });
  };
  // The first pass covers what earlier sessions left; later passes follow this session's counters.
  const firstPass = setTimeout(pass, FIRST_PASS_DELAY_MS);
  const timer = setInterval(pass, CHECK_INTERVAL_MS);
  firstPass.unref?.();
  timer.unref?.();
  return async () => {
    stopped = true;
    clearTimeout(firstPass);
    clearInterval(timer);
    await running;
  };
};
