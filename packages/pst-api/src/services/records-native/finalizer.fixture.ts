import type { NativeHostFinalize, NativeSourceAdmission } from "pstdio-records";

/** These fixtures own a direct Core Store; production uses the manager's commit serial and guards. */
export const nativeFixtureAdmission = () => {
  const controller = new AbortController();
  const admission: NativeSourceAdmission = {
    signal: controller.signal,
    assertCurrent: () => controller.signal.throwIfAborted(),
  };
  const finalize: NativeHostFinalize = async (request, mutate) => {
    const assertCurrent = () => {
      admission.assertCurrent();
      request.admission.signal.throwIfAborted();
      request.admission.assertCurrent();
    };
    assertCurrent();
    return mutate({ assertCurrent, validateChanges: assertCurrent });
  };
  return {
    admission,
    finalize,
    close: () => controller.abort(new Error("Native fixture source closed")),
  };
};
