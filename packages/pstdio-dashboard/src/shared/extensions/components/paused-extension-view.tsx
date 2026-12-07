import { EmptyState } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { CirclePause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { pausedExtensions } from "../paused-extensions";

// Below this height a view is chrome (a header or status bar), so the placeholder
// shrinks to one line instead of a centered empty state.
const COMPACT_MAX_HEIGHT = 160;

interface PausedExtensionViewProps {
  installedExtensionId: string;
  name: string;
}

// Takes the place of every view of an extension paused from the performance
// monitor. The view keeps its tab and place, so Resume brings it back in place.
export const PausedExtensionView = (props: PausedExtensionViewProps) => {
  const { installedExtensionId, name } = props;
  const { t } = useTranslation("settings");
  const container = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setCompact((entry?.contentRect.height ?? 0) < COMPACT_MAX_HEIGHT));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const resume = () => pausedExtensions.resume(installedExtensionId);

  return (
    <div ref={container} data-testid="paused-extension-view" style={{ height: "100%", width: "100%" }}>
      {compact ? (
        <div
          className="dashboard-row"
          style={{
            gap: "var(--pstdio-space-md)",
            height: "100%",
            paddingInline: "var(--pstdio-space-lg)",
            color: "var(--ui-muted-foreground)",
          }}
        >
          <CirclePause size={14} />
          <p
            className="dashboard-label-small"
            style={{ fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {t("performance.paused.title", { name })}
          </p>
          <SdkButton data-size="xs" data-variant="ghost" onClick={resume}>
            <Play />
            {t("performance.paused.resume")}
          </SdkButton>
        </div>
      ) : (
        <div className="dashboard-row" style={{ justifyContent: "center", height: "100%" }}>
          <EmptyState
            icon={<CirclePause />}
            title={t("performance.paused.title", { name })}
            description={t("performance.paused.body")}
          >
            <SdkButton data-size="sm" data-variant="outline" onClick={resume}>
              <Play />
              {t("performance.paused.resume")}
            </SdkButton>
          </EmptyState>
        </div>
      )}
    </div>
  );
};
