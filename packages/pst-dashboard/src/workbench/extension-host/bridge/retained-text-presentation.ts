import type { TextEditingSession } from "@pstdio/sdk/extensions";
import type { NativeTextPresentation } from "../../model/registries/renderers/file-renderer-registry";

/** Retained DOM can outlive admission. One queue owns release before any successor is constructed. */
export const createRetainedTextPresentation = (connect: () => NativeTextPresentation) => {
  let current: NativeTextPresentation | undefined;
  let admitted: TextEditingSession | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  const run = <Value>(operation: () => Promise<Value>) => {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  };
  const replace = async () => {
    retry = replace;
    await current?.close();
    admitted = undefined;
    const next = connect();
    current = next;
    const session = await next.open();
    admitted = session;
    retry = async () => {
      if (session.getSnapshot().error?.code !== "session_closed") {
        try {
          return await next.retry();
        } catch (error) {
          if ((error as { code?: unknown })?.code !== "session_closed") throw error;
        }
      }
      return replace();
    };
    return session;
  };
  let retry = replace;
  // A refused replacement also leaves the original session responsible for its
  // pending updates. Closing it again would run the same failed flush.
  const recover = () => (current && admitted?.getSnapshot().pending ? current.retry() : retry());
  return {
    session: () => admitted,
    owns: (session: TextEditingSession) => session === admitted,
    open: () => run(replace),
    // A real placement close may have drained the session while its DOM survived.
    resume: () =>
      run(async () => {
        const state = admitted?.getSnapshot();
        if (!admitted || state?.closing) return replace();
        if (state?.error?.code === "session_closed") return recover();
        return admitted;
      }),
    retry: () => run(recover),
    close: () =>
      run(async () => {
        const previous = admitted;
        admitted = undefined;
        try {
          await current?.close();
        } catch (error) {
          if (previous?.getSnapshot().pending) admitted = previous;
          throw error;
        }
      }),
  };
};
