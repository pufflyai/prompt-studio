import type { TextEditingSession } from "@pstdio/sdk/extensions";
import { useEffect, useRef, useState } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import { createRetainedTextPresentation } from "../../extension-host/bridge/retained-text-presentation";
import type { NativeTextPresentation } from "../../model/registries/renderers/file-renderer-registry";

const isClosed = (error: unknown) => (error as { code?: unknown })?.code === "session_closed";

const connectionFailure = (pending: boolean) => workbenchText(pending ? "saveFailed" : "connectDocumentFailed");

const textConnectionErrorMessage = (error: unknown, retained: boolean) => {
  if (isClosed(error)) return connectionFailure(retained);
  if (typeof error === "string") return error;
  const message = (error as { message?: unknown })?.message;
  return typeof message === "string" ? message : workbenchText("connectDocumentFailed");
};

type ObservationMode = "active" | "replacement" | "blocked";

const createSessionObserver = (
  session: TextEditingSession,
  mode: ObservationMode,
  report: (message?: string) => void,
  recover: () => void,
) => {
  let status = mode;
  return () => {
    const state = session.getSnapshot();
    if (state.closing) return;
    // Binding a replacement can itself send a cursor request. Re-arm automatic
    // recovery on editing, never on a timer or presence traffic alone.
    if (!state.error && state.connected) {
      if (status === "blocked") report(undefined);
      if (status === "blocked" || state.pending) status = "active";
      return;
    }
    if (!isClosed(state.error) || status === "blocked") return;
    if (status === "active") return recover();
    status = "blocked";
    report(connectionFailure(state.pending));
  };
};

const followTextPresentation = (
  presentation: ReturnType<typeof createRetainedTextPresentation>,
  setSession: (value: TextEditingSession) => void,
  setOpeningError: (message?: string) => void,
) => {
  let mounted = true;
  let busy = false;
  let unsubscribe: (() => void) | undefined;
  const observe = (value: TextEditingSession, mode: ObservationMode) => {
    const check = createSessionObserver(value, mode, setOpeningError, () => {
      if (mounted && presentation.owns(value)) void receive(presentation.resume, true);
    });
    unsubscribe = value.subscribe(check);
    if (mode !== "blocked") check();
  };
  const receive = async (operation: () => Promise<TextEditingSession>, recovering = false) => {
    if (busy) return;
    busy = true;
    unsubscribe?.();
    setOpeningError(undefined);
    // An effect probe can retire this mount before it admits any host work.
    await Promise.resolve();
    if (!mounted) return;
    try {
      const value = await operation();
      if (!mounted) return;
      busy = false;
      setSession(value);
      observe(value, recovering ? "replacement" : "active");
    } catch (error) {
      if (!mounted) return;
      busy = false;
      const retained = presentation.session();
      if (isClosed(error) && !retained && !recovering) {
        await receive(presentation.resume, true);
        return;
      }
      setOpeningError(textConnectionErrorMessage(error, !!retained));
      // A refused close leaves the original session in charge of unsaved text.
      // Observe its next update without immediately replaying the same failure.
      if (retained) observe(retained, "blocked");
    }
  };
  void receive(presentation.resume);
  return {
    retry: () => receive(presentation.retry),
    stop() {
      mounted = false;
      unsubscribe?.();
    },
  };
};

export const usePublicTextPresentation = (connect: () => NativeTextPresentation, open: boolean) => {
  const connectRef = useRef(connect);
  connectRef.current = connect;
  const [session, setSession] = useState<TextEditingSession>();
  const [openingError, setOpeningError] = useState<string>();
  const retryRef = useRef<() => Promise<void>>(async () => {});
  const [presentation] = useState(() => createRetainedTextPresentation(() => connectRef.current()));
  // The inert host controls input. The keyed editor lifetime owns the connection.
  useEffect(
    () => () => {
      void presentation.close().catch(() => {});
    },
    [presentation],
  );
  useEffect(() => {
    if (!open) return;
    const active = followTextPresentation(presentation, setSession, setOpeningError);
    retryRef.current = active.retry;
    return () => {
      active.stop();
      retryRef.current = async () => {};
    };
  }, [open, presentation]);
  return { session, openingError, presentation, retry: () => retryRef.current() };
};
