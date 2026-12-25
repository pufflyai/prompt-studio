import { Box, Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { ChartLine, Gauge, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { hasReadings, QuotaList } from "./components/quota-list";
import type { ProviderQuotas } from "./shared";
import { useT } from "./translations";

interface QuotaSurfaceProps {
  providers?: ProviderQuotas[];
  dashboard: boolean;
  onDashboardChange(expanded: boolean): void;
  current?: ProviderQuotas;
  unavailable?: boolean;
  error?: string;
  onDismissError(): void;
  now: number;
}

export const QuotaSurface = (props: QuotaSurfaceProps) => {
  const { providers, current, dashboard, onDashboardChange, unavailable = false, error, onDismissError, now } = props;
  const canGraph = providers?.some(hasReadings) ?? false;
  useLayoutEffect(() => {
    if (dashboard && !canGraph) onDashboardChange(false);
  }, [dashboard, canGraph, onDashboardChange]);
  const header = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [naturalHeight, setNaturalHeight] = useState<number>();
  useLayoutEffect(() => {
    const heading = header.current;
    const readings = content.current;
    if (!heading || !readings) return;
    // The host measures the full content. Only the ScrollArea viewport is constrained by the iframe height.
    const measure = () => setNaturalHeight(heading.offsetHeight + readings.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(heading);
    observer.observe(readings);
    measure();
    return () => observer.disconnect();
  }, []);

  const t = useT();
  const currentReport = providers?.find((provider) => provider.id === current?.id);
  const allProviders =
    providers && currentReport
      ? [currentReport, ...providers.filter((provider) => provider.id !== currentReport.id)]
      : providers;
  const reading = providers === undefined && !unavailable && !error;
  return (
    <Box maxW="100vw" minH={naturalHeight === undefined ? undefined : `${naturalHeight}px`}>
      <Stack gap="0" minH="0" maxH="100dvh" overflow="clip">
        <HStack ref={header} p="md" pb="xs" flexShrink="0" gap="xs">
          <Text as="h2" textStyle="paragraph/M/medium" flex="1">
            {t("views.details", "Agent quotas")}
          </Text>
          {canGraph && (
            <IconButton
              aria-label={
                dashboard ? t("details.collapse", "Show compact quotas") : t("details.expand", "Show quota dashboard")
              }
              size="xs"
              variant="ghost"
              aria-controls="quota-readings"
              aria-pressed={dashboard}
              onClick={() => onDashboardChange(!dashboard)}
            >
              <ChartLine aria-hidden="true" />
            </IconButton>
          )}
        </HStack>
        <ScrollArea minH="0" contentRef={content} viewportProps={{ overscrollBehaviorY: "contain" }}>
          <Stack id="quota-readings" gap="sm" px="md" aria-busy={reading}>
            {error && (
              <HStack role="alert" color="fg.error" justify="space-between">
                <Text textStyle="paragraph/S/regular">{error}</Text>
                <Button
                  size="2xs"
                  variant="ghost"
                  aria-label={t("details.dismiss", "Dismiss error")}
                  onClick={onDismissError}
                >
                  <X size={14} />
                </Button>
              </HStack>
            )}
            {reading && (
              <Text role="status" textStyle="paragraph/S/regular" color="fg.muted" pb="md">
                {t("details.reading", "Reading quotas…")}
              </Text>
            )}
            {!!allProviders?.length && (
              <QuotaList providers={allProviders} dashboard={dashboard && canGraph} now={now} />
            )}
            {!allProviders?.length && !reading && !error && (
              <EmptyState
                icon={<Gauge />}
                title={t("details.noData", "No quota data available.")}
                description={allProviders ? t("details.noHarness", "No enabled harnesses report quotas") : undefined}
              />
            )}
          </Stack>
        </ScrollArea>
      </Stack>
    </Box>
  );
};
