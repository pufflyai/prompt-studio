import type { WebviewCommandQuery } from "@pstdio/sdk/extensions";
import { useEffect } from "react";
import { QUOTA_REFRESH_MS } from "./shared";

export const useAutoRefresh = (source: WebviewCommandQuery<unknown>, visible: boolean) => {
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (refresh: boolean) => {
      try {
        if (refresh) await source.refresh(controller.signal);
        else await source.read(controller.signal);
      } catch {
        // The query publishes errors for the view to display.
      }
      // Set the next deadline after this poll settles. Event-driven reads keep this deadline intact.
      if (!controller.signal.aborted) timer = setTimeout(() => void poll(true), QUOTA_REFRESH_MS);
    };
    // Join the initial read on a cold mount and revalidate a retained reading when shown again.
    const { data, error } = source.getSnapshot();
    void poll(data !== undefined || error !== undefined);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [source, visible]);
};
