import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { QuotaList } from "./components/quota-list";
import type { ProviderQuotas } from "./shared";
import { useT } from "./translations";

interface QuotaSurfaceProps {
  providers?: ProviderQuotas[];
  current?: ProviderQuotas;
  canShowAll?: boolean;
  pending?: boolean;
  error?: string;
  onDismissError(): void;
  now: number;
}

export const QuotaSurface = (props: QuotaSurfaceProps) => {
  const { providers, current, canShowAll, pending, error, onDismissError, now } = props;
  const [showAll, setShowAll] = useState(false);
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
  const active = currentReport ?? current;
  const allProviders =
    providers && currentReport
      ? [currentReport, ...providers.filter((provider) => provider.id !== currentReport.id)]
      : providers;
  const quickProviders = active ? [active] : undefined;
  const visibleProviders = showAll ? allProviders : quickProviders;
  const reading = showAll ? providers === undefined : !active && pending;
  return (
    <Box minH={naturalHeight === undefined ? undefined : `${naturalHeight}px`}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 0,
          minHeight: 0,
          maxHeight: "100dvh",
          overflow: "clip",
        }}
      >
        <div
          ref={header}
          style={{
            display: "flex",
            alignItems: "center",
            padding: "var(--pstdio-space-xl)",
            paddingBottom: "var(--pstdio-space-md)",
            flexShrink: "0",
            gap: "var(--pstdio-space-md)",
          }}
        >
          <Text as="h2" textStyle="paragraph/M/medium" flex="1">
            {t("views.details", "Agent quotas")}
          </Text>
          {(canShowAll || showAll) && (
            <Button
              size="xs"
              variant="ghost"
              aria-controls="quota-readings"
              aria-expanded={showAll}
              onClick={() => {
                if (showAll && detailedProvider !== active?.id) setDetailedProvider(undefined);
                setShowAll(!showAll);
              }}
            >
              {showAll ? t("details.showCurrent", "Show current") : t("details.showAll", "Show all")}
              {showAll ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </Button>
          )}
        </div>
        <ScrollArea minH="0" contentRef={content} viewportProps={{ overscrollBehaviorY: "contain" }}>
          <Stack id="quota-readings" gap="sm" px="md" aria-busy={reading && !error}>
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
            {reading && !error && (
              <Text role="status" textStyle="paragraph/S/regular" color="fg.muted" pb="md">
                {t("details.reading", "Reading quotas…")}
              </Text>
            )}
            {(visibleProviders || (!reading && !error)) && (
              <QuotaList
                providers={visibleProviders ?? []}
                detailedProvider={detailedProvider}
                onToggleDetails={(id) => setDetailedProvider(detailedProvider === id ? undefined : id)}
                now={now}
              />
            )}
          </Stack>
        </ScrollArea>
      </div>
    </Box>
  );
};
