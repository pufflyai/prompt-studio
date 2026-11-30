import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { ChevronDown, ChevronUp, RefreshCw, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { QuotaList } from "./components/quota-list";
import type { ProviderQuotas } from "./shared";
import { useT } from "./translations";

interface QuotaSurfaceProps {
  providers?: ProviderQuotas[];
  error?: string;
  refreshing?: boolean;
  onRefresh(): void;
  onDismissError(): void;
  now: number;
}

export const QuotaSurface = (props: QuotaSurfaceProps) => {
  const { providers, error, refreshing, onRefresh, onDismissError, now } = props;
  const [expanded, setExpanded] = useState(false);
  const header = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [naturalHeight, setNaturalHeight] = useState<number>();
  useLayoutEffect(() => {
    const heading = header.current;
    const readings = content.current;
    if (!heading || !readings) return;
    // The host measures the outer view, while the scroll viewport stays within the iframe's current height.
    const measure = () => setNaturalHeight(heading.offsetHeight + readings.offsetHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(heading);
    observer.observe(readings);
    measure();
    return () => observer.disconnect();
  }, []);
  const t = useT();
  const list = (
    <Stack id="quota-readings" gap="sm" px="md" aria-busy={providers === undefined && !error}>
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
      {providers ? (
        <QuotaList providers={providers} detailed={expanded} now={now} />
      ) : (
        !error && (
          <Text role="status" textStyle="paragraph/S/regular" color="fg.muted">
            {t("details.reading", "Reading quotas…")}
          </Text>
        )
      )}
    </Stack>
  );
  return (
    <Box minH={naturalHeight === undefined ? undefined : `${naturalHeight}px`}>
      <Stack gap="0" minH="0" maxH="100dvh" overflow="hidden">
        <HStack ref={header} p="md" pb="xs" flexShrink="0" gap="xs">
          <Text textStyle="paragraph/M/medium" flex="1">
            {t("views.details", "Agent quotas")}
          </Text>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls="quota-readings"
          >
            {expanded ? t("details.showOverview", "Overview") : t("details.showDetails", "Detailed view")}
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            loading={refreshing}
            onClick={onRefresh}
            aria-label={t("details.refresh", "Refresh quotas")}
          >
            <RefreshCw size={14} />
          </Button>
        </HStack>
        <ScrollArea minH="0" contentRef={content}>
          {list}
        </ScrollArea>
      </Stack>
    </Box>
  );
};
