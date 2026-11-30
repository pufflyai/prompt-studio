import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { ChevronDown, ChevronUp, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { QuotaList } from "./components/quota-list";
import type { ProviderQuotas } from "./shared";
import { useT } from "./translations";

interface QuotaSurfaceProps {
  providers?: ProviderQuotas[];
  error?: string;
  refreshing?: boolean;
  onRefresh(): void;
  onDismissError(): void;
  dashboard?: boolean;
  now: number;
}

export const QuotaSurface = (props: QuotaSurfaceProps) => {
  const { dashboard, providers, error, refreshing, onRefresh, onDismissError, now } = props;
  const [expanded, setExpanded] = useState(false);
  const detailed = Boolean(dashboard || expanded);
  const t = useT();
  const list = (
    <Stack id="quota-readings" gap="sm" p="md" pt="xs" aria-busy={providers === undefined && !error}>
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
        <QuotaList providers={providers} detailed={detailed} dashboard={dashboard} now={now} />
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
    <Stack gap="0" h={dashboard ? "100dvh" : undefined} minH="0" maxW={dashboard ? "4xl" : undefined} mx="auto">
      <HStack
        position={dashboard ? undefined : "sticky"}
        top="0"
        zIndex={1}
        bg="bg"
        p="md"
        pb="sm"
        flexShrink="0"
        gap="xs"
      >
        <Text textStyle="paragraph/M/medium" flex="1">
          {t("views.details", "Agent quotas")}
        </Text>
        {!dashboard && (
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
        )}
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
      {dashboard ? (
        <ScrollArea flex="1" minH="0">
          {list}
        </ScrollArea>
      ) : (
        list
      )}
    </Stack>
  );
};
