import type { TextEditingSession } from "@pstdio/sdk/extensions";
import { useEffect, useRef, useState } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import { createRetainedTextPresentation } from "../../extension-host/bridge/retained-text-presentation";
import type { NativeTextPresentation } from "../../model/registries/renderers/file-renderer-registry";

const textConnectionErrorMessage = (error: unknown) => {
  if (typeof error === "string") return error;
  const message = (error as { message?: unknown })?.message;
  return typeof message === "string" ? message : workbenchText("connectDocumentFailed");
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
    let mounted = true;
    const receive = async (operation: () => Promise<TextEditingSession | undefined>) => {
      setOpeningError(undefined);
      try {
        // An effect probe can retire this mount before it admits any host work.
        // Once admitted, the retained presentation still drains its normal close barrier.
        await Promise.resolve();
        if (!mounted) return;
        const value = await operation();
        if (mounted && value) setSession(value);
      } catch (error) {
        if (mounted) setOpeningError(textConnectionErrorMessage(error));
      }
    };
    retryRef.current = () => receive(presentation.retry);
    void receive(presentation.resume);
    return () => {
      mounted = false;
      retryRef.current = async () => {};
    };
  }, [open, presentation]);
  return { session, openingError, presentation, retry: () => retryRef.current() };
};
