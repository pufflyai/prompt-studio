import { Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { Chip, EmptyState } from "@pstdio/ui";
import { useEffect, useState } from "react";
import type { Translate } from "../workspace-monitoring-ui";
import { HealthTimeline, SeriesChart } from "./charts";
import { relayHealth, relayHealthMaxAgeMs, type Snapshot } from "./model";

interface RelayMonitoringOverviewProps {
  snapshot?: Snapshot | null;
  t: Translate;
}

export function RelayMonitoringOverview({ snapshot, t }: RelayMonitoringOverviewProps) {
  const queriedAt = snapshot?.queriedAt;
  const [expired, setExpired] = useState<number>();
  useEffect(() => {
    if (queriedAt === undefined) return;
    const timer = window.setTimeout(
      () => setExpired(queriedAt),
      Math.max(0, queriedAt * 1000 + relayHealthMaxAgeMs - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [queriedAt]);
  const health = relayHealth(expired === queriedAt ? undefined : (snapshot ?? undefined));
  const labels = {
    unknown: t("cloud-workspaces.relay-health-unknown", "Unknown"),
    critical: t("cloud-workspaces.relay-health-critical", "Checks failing"),
    incomplete: t("cloud-workspaces.relay-health-incomplete", "Incomplete observations"),
    warning: t("cloud-workspaces.relay-health-warning", "Warning"),
    healthy: t("cloud-workspaces.relay-health-healthy", "Healthy"),
  };
  const historyTitle = t("cloud-workspaces.relay-health-history", "Relay health over time");
  const noObservation = t("cloud-workspaces.relay-no-observations", "No observations in this range.");
  const titles = {
    latency: t("cloud-workspaces.relay-request-latency", "Relay request latency"),
    errors: t("cloud-workspaces.relay-request-failures", "Relay request failures"),
  };
  const connected = snapshot?.connection === "connected" ? snapshot : undefined;
  const domain: [number, number] = [connected?.start ?? 0, connected?.end ?? 0];

  return (
    <Stack as="section" aria-label={t("cloud-workspaces.relay-health", "Relay health")} minW="0" gap="sm">
      <Flex align="center" wrap="wrap" gap="sm">
        <Text as="h2" textStyle="heading/S">
          {t("cloud-workspaces.relay-health", "Relay health")}
        </Text>
        {connected && <Chip>{labels[health]}</Chip>}
        <Text textStyle="label/XS" color="fg.muted">
          UTC
        </Text>
      </Flex>
      {snapshot === undefined && (
        <Text role="status" color="fg.muted">
          {t("cloud-workspaces.monitoring-loading-count", "Loading…")}
        </Text>
      )}
      {snapshot !== undefined && !connected && (
        <EmptyState
          title={t("cloud-workspaces.relay-health-unavailable", "Relay monitoring is unavailable.")}
          description={snapshot?.message}
        />
      )}
      {connected && (
        <>
          {connected.message && <Text color="fg.muted">{connected.message}</Text>}
          <Stack gap="xs" minW="0">
            <Text as="h3" textStyle="label/M/medium">
              {historyTitle}
            </Text>
            <HealthTimeline intervals={connected.health} domain={domain} />
          </Stack>
          <SimpleGrid minChildWidth="min(100%, calc({sizes.xs} - {spacing.md} / 2))" gap="md" alignItems="start">
            {(Object.keys(titles) as (keyof typeof titles)[]).map((id) => {
              const panel = connected.panels.find((panel) => panel.id === id);
              return (
                <Stack key={id} minW="0" gap="xs">
                  <Text as="h3" textStyle="label/M/medium">
                    {titles[id]}
                  </Text>
                  {panel?.points.some(({ value }) => value !== null) ? (
                    <SeriesChart panel={{ ...panel, title: titles[id] }} domain={domain} />
                  ) : (
                    <EmptyState title={panel?.error ?? noObservation} />
                  )}
                </Stack>
              );
            })}
          </SimpleGrid>
        </>
      )}
    </Stack>
  );
}
