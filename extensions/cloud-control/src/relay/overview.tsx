import { Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { Chip, EmptyState, SegmentedControl } from "@pstdio/ui";
import { useEffect, useState } from "react";
import type { Translate } from "../workspace-monitoring-ui";
import { HealthTimeline, SeriesChart } from "./charts";
import { relayHealth, relayHealthMaxAgeMs, type Section, type Snapshot } from "./model";

export interface RelaySectionControl {
  value: Section;
  onChange(section: Section): void;
}

interface RelayMonitoringOverviewProps {
  snapshot?: Snapshot | null;
  section?: RelaySectionControl;
  t: Translate;
}

export function RelayMonitoringOverview({ snapshot, section, t }: RelayMonitoringOverviewProps) {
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
  const sectionOptions: { value: Section; label: string }[] = [
    { value: "Overview", label: t("cloud-workspaces.relay-section-overview", "Overview") },
    { value: "Sync", label: t("cloud-workspaces.relay-section-sync", "Sync") },
    { value: "Storage", label: t("cloud-workspaces.relay-section-storage", "Storage") },
    { value: "Infrastructure", label: t("cloud-workspaces.relay-section-infrastructure", "Infrastructure") },
    { value: "Failures", label: t("cloud-workspaces.relay-section-failures", "Failures") },
  ];
  const titles: Record<string, string> = {
    latency: t("cloud-workspaces.relay-request-latency", "Relay request latency"),
    errors: t("cloud-workspaces.relay-request-failures", "Relay request failures"),
    storage: t("cloud-workspaces.relay-stored-data", "Stored data · configured accounts"),
    resources: t("cloud-workspaces.relay-instance-resources", "CPU and memory · busiest instance"),
    cleanup: t("cloud-workspaces.relay-cleanup-backlog", "Expired cleanup backlog"),
    live: t("cloud-workspaces.relay-live-delivery", "Live canary delivery"),
    capacity: t("cloud-workspaces.relay-capacity", "Capacity and headroom"),
    ingestion: t("cloud-workspaces.relay-observation-age", "Observation age"),
    sync: t("cloud-workspaces.relay-sync-round-trip", "Encrypted sync round trip"),
    blobs: t("cloud-workspaces.relay-blob-integrity", "Blob integrity round trip"),
    tls: t("cloud-workspaces.relay-tls-lifetime", "TLS certificate lifetime"),
    deployments: t("cloud-workspaces.relay-observed-builds", "Observed Relay builds"),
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
      </Flex>
      {section && (
        <Stack align="start" overflowX="auto" flexShrink={0}>
          <SegmentedControl
            aria-label={t("cloud-workspaces.relay-section", "Relay monitoring section")}
            value={section.value}
            onValueChange={(value) => section.onChange(value as Section)}
            options={sectionOptions}
          />
        </Stack>
      )}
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
          {section && section.value !== connected.section ? (
            <Text role="status" color="fg.muted">
              {t("cloud-workspaces.monitoring-loading-count", "Loading…")}
            </Text>
          ) : (
            <SimpleGrid minChildWidth="min(100%, calc({sizes.xs} - {spacing.md} / 2))" gap="md" alignItems="start">
              {connected.panels.map((panel) => {
                const title = titles[panel.id] ?? panel.title;
                return (
                  <Stack key={panel.id} minW="0" gap="xs">
                    <Text as="h3" textStyle="label/M/medium">
                      {title}
                    </Text>
                    {panel.points.some(({ value }) => value !== null) ? (
                      <SeriesChart panel={{ ...panel, title }} domain={domain} />
                    ) : (
                      <Text color="fg.muted">{panel.error ?? noObservation}</Text>
                    )}
                  </Stack>
                );
              })}
            </SimpleGrid>
          )}
        </>
      )}
    </Stack>
  );
}
