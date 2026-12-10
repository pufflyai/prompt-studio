import { createLogger } from "pstdio-logging";
import { createRuntimeLoginUrl } from "../security/runtime-session";

import { waitForStartupReadiness } from "./startup-document";

const logger = createLogger({ component: "desktop", level: "info", service: "pstdio-desktop", sync: true });

export const traceWorkbenchStartup = <T>(phase: string, operation: Promise<T>) => {
  logger.info({ event: "desktop.workbench.startup", phase, state: "started" });
  void operation.then(
    () => logger.info({ event: "desktop.workbench.startup", phase, state: "completed" }),
    () => logger.info({ event: "desktop.workbench.startup", phase, state: "failed" }),
  );
  return operation;
};

interface WorkbenchDocument {
  loadURL(url: string): Promise<void>;
  executeJavaScript(script: string): Promise<unknown>;
  stop(): void;
}

export const prepareWorkbenchDocument = async (
  contents: WorkbenchDocument,
  runtime: Parameters<typeof createRuntimeLoginUrl>[1],
  runtimeReady: Promise<unknown>,
  fetcher: Parameters<typeof createRuntimeLoginUrl>[0] = fetch,
  signal?: AbortSignal,
) => {
  const controller = new AbortController();
  const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  // Assets are available while migrations run, but the login endpoint waits for the database.
  const login = waitForStartupReadiness(requestSignal, runtimeReady).then(() => {
    requestSignal.throwIfAborted();
    return traceWorkbenchStartup(
      "login",
      createRuntimeLoginUrl((input, init) => fetcher(input, { ...init, signal: requestSignal }), runtime),
    );
  });
  const navigation = traceWorkbenchStartup(
    "document",
    Promise.resolve().then(() => {
      requestSignal.throwIfAborted();
      return contents.loadURL(`${runtime.origin}/?desktop-startup=1`);
    }),
  );
  try {
    const [loginUrl] = await Promise.all([login, navigation]);
    requestSignal.throwIfAborted();
    await traceWorkbenchStartup(
      "login-link",
      contents.executeJavaScript(`void (window.location.hash = ${JSON.stringify(new URL(loginUrl).hash)})`),
    );
  } catch (error) {
    // Promise.all does not stop its sibling. A late navigation can abort Retry's replacement document.
    controller.abort();
    const stopped = Promise.resolve().then(() => contents.stop());
    await Promise.allSettled([login, navigation, stopped]);
    throw error;
  }
};
