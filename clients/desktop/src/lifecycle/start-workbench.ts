import type { RuntimeDescriptor } from "pstdio/runtime";
import type { DesktopRuntimeManager } from "../runtime/runtime-manager";
import type { DesktopWindowController } from "../windows/window-controller";
import { traceWorkbenchStartup } from "../windows/workbench-loading";

export const startWorkbench = async (
  window: Pick<DesktopWindowController, "showLifecycle" | "prepareWorkbench" | "showWorkbench">,
  runtimeManager: Pick<DesktopRuntimeManager, "start" | "cancelStart">,
) => {
  const preparationFailure = Promise.withResolvers<never>();
  let readiness: ReturnType<typeof runtimeManager.start> | undefined;
  try {
    const lifecycle = traceWorkbenchStartup("lifecycle", window.showLifecycle());
    const announced = Promise.withResolvers<RuntimeDescriptor>();
    const ready = traceWorkbenchStartup("runtime", runtimeManager.start(announced.resolve));
    readiness = ready;
    void announced.promise
      .then((descriptor) => window.prepareWorkbench(descriptor, ready))
      .catch((error: unknown) => {
        // A failed runtime can also close navigation. Preserve the runtime's diagnosis.
        if (error instanceof Error && error.message.startsWith("workbench_unavailable:")) {
          preparationFailure.reject(error);
        }
      });
    const [, runtime] = await Promise.all([
      lifecycle,
      Promise.race([readiness, preparationFailure.promise]).then(async (runtime) => {
        await traceWorkbenchStartup("presentation", window.showWorkbench(runtime.descriptor));
        return runtime;
      }),
    ]);
    return runtime;
  } catch (error) {
    // Recovery and Retry must wait for the failed readiness attempt and its child to stop.
    await runtimeManager.cancelStart();
    if (error instanceof Error && error.message.startsWith("workbench_unavailable:")) {
      const failure = await readiness?.catch((failure: unknown) => failure);
      // A failed runtime can close asset requests before its diagnosis reaches readiness.
      // Prefer an explicit runtime diagnosis; cancellation alone must not replace the renderer error.
      if (
        failure instanceof Error &&
        /^(?:port_bind_failure|pglite_ownership_conflict|pglite_recovery_failure): /.test(failure.message)
      )
        throw failure;
    }
    throw error;
  }
};
