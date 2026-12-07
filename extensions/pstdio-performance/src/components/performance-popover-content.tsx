import { IconButton, Text } from "@chakra-ui/react";
import { AlertMessage, PopoverHeader, ScrollArea, Tooltip } from "@pstdio/ui";
import { Check, Copy, Gauge } from "lucide-react";
import { extensionName } from "../cpu-sources";
import { performanceHistory } from "../performance-history";
import { useTranslations } from "../translations";
import { BackendSection } from "./backend-section";
import { CpuSection, type CpuSectionProps } from "./cpu-section";
import { FrameRateBars, frameRateColor } from "./frame-rate-bars";
import { ReactRenderControl, type ReactRenderControlProps } from "./react-render-control";

// Electron names only utility processes, so the others need a readable role.
const ROLE_LABELS: Record<string, string> = {
  main: "App",
  gpu: "GPU",
  utility: "Utility process",
  workbench: "Workbench",
  startup: "Startup window",
  "extension-frames": "Extension frames",
  renderer: "Renderer",
  other: "Other process",
};

interface FrameRateSectionProps {
  buckets: number[];
}

const FrameRateSection = (props: FrameRateSectionProps) => {
  const { buckets } = props;
  const { t } = useTranslations();
  const current = buckets.at(-1);
  const average = buckets.length > 0 ? Math.round(buckets.reduce((sum, fps) => sum + fps, 0) / buckets.length) : null;
  const minimum = buckets.length > 0 ? Math.min(...buckets) : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
      <div style={{ display: "flex", alignItems: "end", gap: "var(--pstdio-space-xs)" }}>
        <Text
          textStyle="mono/3XL/semibold"
          // The readout is the popover's headline, so a smooth rate keeps full contrast.
          color={current !== undefined && current >= 50 ? "fg" : frameRateColor(current)}
        >
          {current ?? "–"}
        </Text>
        <Text textStyle="label/S/regular" color="fg.muted">
          fps
        </Text>
        <Text textStyle="mono/XS" color="fg.muted" marginLeft="auto">
          {t("popover.avgMin", "avg {{avg}} · min {{min}}", { avg: average ?? "–", min: minimum ?? "–" })}
        </Text>
      </div>
      <FrameRateBars buckets={buckets} count={30} height="performance-chart" width="auto" gap="3xs" />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          justifyContent: "space-between",
        }}
      >
        <Text textStyle="label/2XS" color="fg.subtle">
          {t("popover.ago", "30 s ago")}
        </Text>
        <Text textStyle="label/2XS" color="fg.subtle">
          {t("popover.now", "now")}
        </Text>
      </div>
    </div>
  );
};

export interface PerformancePopoverContentProps extends CpuSectionProps {
  renderOverlay?: ReactRenderControlProps;
  copied?: boolean;
  copying?: boolean;
  actionError?: { message: string; source: "metrics" | "render-overlay" };
  onCopy: () => void;
  onDismissActionError: () => void;
}

export const PerformancePopoverContent = (props: PerformancePopoverContentProps) => {
  const { copied, copying, actionError, onCopy, onDismissActionError, renderOverlay, ...cpu } = props;
  const { snapshot } = cpu;
  const { t } = useTranslations();
  const buckets = snapshot?.frameRate ?? [];
  const sustained = snapshot?.processes.find((process) => process.sustainedHighCpu);
  // Any process can stay busy, including the GPU and other helpers.
  const sustainedName = () => {
    if (!sustained) return "";
    if (sustained.role === "workbench") return t("popover.workbench", "Workbench");
    if (sustained.extensionFrames.length > 0)
      return [...new Set(sustained.extensionFrames.map((frame) => extensionName(frame.webviewId)))].join(", ");
    return sustained.name ?? t(`popover.roles.${sustained.role}`, ROLE_LABELS[sustained.role] ?? sustained.role);
  };
  const copyLabel = copied
    ? t("popover.copied", "Performance snapshot copied")
    : t("popover.copy", "Copy performance snapshot");
  const actionAlert = actionError ? (
    <AlertMessage status="error" title={actionError.message} onClose={onDismissActionError} />
  ) : null;

  return (
    <div
      data-testid="performance-popover"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 0,
        minHeight: 0,
        maxHeight: "100dvh",
        overflow: "hidden",
      }}
    >
      <PopoverHeader
        icon={<Gauge />}
        title={t("popover.title", "Performance")}
        flexShrink="0"
        actions={
          <Tooltip content={copyLabel}>
            <IconButton size="2xs" variant="ghost" aria-label={copyLabel} loading={copying} onClick={onCopy}>
              {copied ? <Check /> : <Copy />}
            </IconButton>
          </Tooltip>
        }
      />
      <ScrollArea minH="0" contentProps={{ paddingX: "md", paddingBottom: "sm" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
          {actionError?.source === "metrics" ? actionAlert : null}
          <FrameRateSection buckets={buckets} />
          {sustained ? (
            <AlertMessage status="warning" title={t("popover.sustainedTitle", "Sustained high CPU")}>
              {t("popover.sustainedBody", "{{process}} averaged {{cpu}} CPU over the last {{seconds}} seconds.", {
                process: sustainedName(),
                cpu: `${sustained.averageCpuPercent}%`,
                seconds: (snapshot?.warning?.windowMs ?? 0) / 1000,
              })}
            </AlertMessage>
          ) : null}
          {snapshot?.version === 2 ? (
            <>
              <div
                style={{ borderTopWidth: "1px", borderTopStyle: "solid", borderColor: "var(--pstdio-border-subtle)" }}
              />
              <BackendSection history={performanceHistory(snapshot)} />
            </>
          ) : null}
          <div style={{ borderTopWidth: "1px", borderTopStyle: "solid", borderColor: "var(--pstdio-border-subtle)" }} />
          <CpuSection {...cpu} />
        </div>
      </ScrollArea>
      {renderOverlay ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--pstdio-space-md)",
            flexShrink: "0",
            paddingInline: "var(--pstdio-space-xl)",
            paddingBlock: "var(--pstdio-space-lg)",
            borderTopWidth: "1px",
            borderTopStyle: "solid",
            borderColor: "var(--pstdio-border-subtle)",
          }}
        >
          {actionError?.source === "render-overlay" ? actionAlert : null}
          <ReactRenderControl {...renderOverlay} />
        </div>
      ) : null}
    </div>
  );
};
