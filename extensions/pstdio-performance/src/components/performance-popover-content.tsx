import { Box, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, PopoverHeader, ScrollArea, Tooltip } from "@pstdio/ui";
import { Check, Copy, Gauge } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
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
    <Stack gap="2xs">
      <HStack alignItems="end" gap="2xs">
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
      </HStack>
      <FrameRateBars buckets={buckets} count={30} height="performance-chart" width="auto" gap="3xs" />
      <HStack justifyContent="space-between">
        <Text textStyle="label/2XS" color="fg.subtle">
          {t("popover.ago", "30 s ago")}
        </Text>
        <Text textStyle="label/2XS" color="fg.subtle">
          {t("popover.now", "now")}
        </Text>
      </HStack>
    </Stack>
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
  const header = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const [naturalHeight, setNaturalHeight] = useState<number>();
  const hasFooter = renderOverlay !== undefined;
  useLayoutEffect(() => {
    // Measure the readings independently of the iframe so they can grow behind the scroll area.
    const sections = [header.current, content.current, hasFooter ? footer.current : null].filter(
      (section) => section !== null,
    );
    const measure = () =>
      setNaturalHeight(
        Math.ceil(sections.reduce((height, section) => height + section.getBoundingClientRect().height, 0)),
      );
    const observer = new ResizeObserver(measure);
    for (const section of sections) observer.observe(section);
    measure();
    return () => observer.disconnect();
  }, [hasFooter]);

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
    <Box minH={naturalHeight === undefined ? undefined : `${naturalHeight}px`}>
      <Stack gap="0" minH="0" maxH="100dvh" overflow="clip" position="sticky" top="0" data-testid="performance-popover">
        <Box ref={header} flexShrink="0">
          <PopoverHeader
            icon={<Gauge />}
            title={t("popover.title", "Performance")}
            actions={
              <Tooltip content={copyLabel}>
                <IconButton size="2xs" variant="ghost" aria-label={copyLabel} loading={copying} onClick={onCopy}>
                  {copied ? <Check /> : <Copy />}
                </IconButton>
              </Tooltip>
            }
          />
        </Box>
        <ScrollArea
          minH="0"
          contentRef={content}
          contentProps={{ paddingX: "md", paddingBottom: "sm" }}
          viewportProps={{ overscrollBehaviorY: "contain" }}
        >
          <Stack gap="sm">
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
                <Box borderTopWidth="1px" borderColor="border.subtle" />
                <BackendSection history={performanceHistory(snapshot)} />
              </>
            ) : null}
            <Box borderTopWidth="1px" borderColor="border.subtle" />
            <CpuSection {...cpu} />
          </Stack>
        </ScrollArea>
        {renderOverlay ? (
          <Stack
            ref={footer}
            gap="xs"
            flexShrink="0"
            paddingX="md"
            paddingY="sm"
            borderTopWidth="1px"
            borderColor="border.subtle"
          >
            {actionError?.source === "render-overlay" ? actionAlert : null}
            <ReactRenderControl {...renderOverlay} />
          </Stack>
        ) : null}
      </Stack>
    </Box>
  );
};
