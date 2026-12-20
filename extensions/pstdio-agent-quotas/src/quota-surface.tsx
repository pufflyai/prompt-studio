import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { Maximize2, Minimize2, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { QuotaList } from "./components/quota-list";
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
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [detailedProvider, setDetailedProvider] = useState<string>();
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
  const toggleSection = (id: string) => {
    setCollapsed((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]));
  };
  return (
    <Box maxW="100vw" minH={naturalHeight === undefined ? undefined : `${naturalHeight}px`}>
      <Stack gap="0" minH="0" maxH="100dvh" overflow="clip">
        <HStack ref={header} p="md" pb="xs" flexShrink="0" gap="xs">
          <Text as="h2" textStyle="paragraph/M/medium" flex="1">
            {t("views.details", "Agent quotas")}
          </Text>
          {(dashboard || !!allProviders?.length) && (
            <Button
              size="xs"
              variant="ghost"
              aria-controls="quota-readings"
              aria-pressed={dashboard}
              onClick={() => onDashboardChange(!dashboard)}
            >
              {dashboard ? t("details.collapse", "Collapse dashboard") : t("details.expand", "Expand dashboard")}
              {dashboard ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            </Button>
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
            {providers === undefined && !error && (
              <Text role="status" textStyle="paragraph/S/regular" color="fg.muted" pb="md">
                {reading
                  ? t("details.reading", "Reading quotas…")
                  : t("details.unavailable", "Quota readings unavailable.")}
              </Text>
            )}
            {allProviders && (
              <QuotaList
                providers={allProviders}
                dashboard={dashboard}
                collapsed={collapsed}
                onToggleSection={toggleSection}
                detailedProvider={detailedProvider}
                onToggleDetails={(id) => setDetailedProvider(detailedProvider === id ? undefined : id)}
                now={now}
              />
            )}
          </Stack>
        </ScrollArea>
      </Stack>
    </Box>
  );
};
