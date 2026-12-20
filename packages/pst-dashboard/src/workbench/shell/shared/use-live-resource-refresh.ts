import { useContext, useEffect, useEffectEvent } from "react";
import { ViewActivityContext, ViewPreviewContext } from "./view-activity-context";

export const hasLiveStatus = (resource: unknown) =>
  typeof resource === "object" &&
  resource !== null &&
  "metadata" in resource &&
  typeof resource.metadata === "object" &&
  resource.metadata !== null &&
  "liveStatus" in resource.metadata &&
  resource.metadata.liveStatus === true;

// One finite read per visible presentation, regardless of how many links it contains.
export const useLiveResourceRefresh = (enabled: boolean, refresh: () => void | Promise<void>) => {
  const active = useContext(ViewActivityContext);
  const preview = useContext(ViewPreviewContext);
  const update = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled || !active || preview) return;
    let pending = false;
    const check = async () => {
      if (pending || globalThis.document?.hidden) return;
      pending = true;
      try {
        await update();
      } finally {
        pending = false;
      }
    };
    const timer = setInterval(check, 30_000);
    globalThis.document?.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      globalThis.document?.removeEventListener("visibilitychange", check);
    };
  }, [enabled, active, preview]);
};
