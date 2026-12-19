import { Box, Button, Table, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { MonitoringError, type Translate } from "../workspace-monitoring-ui";
import type { commands } from "./commands";

type LogPageResult = Awaited<ReturnType<(typeof commands)["relay.log-page"]["run"]>>;
type FailurePage = Extract<LogPageResult, { status: "ok" }>["page"];

function sameDeployment(left: FailurePage["deployment"], right: FailurePage["deployment"]) {
  return left.id === right.id && left.managerOrigin === right.managerOrigin;
}

function appendPage(page: FailurePage, next: FailurePage, before: string) {
  return {
    ...next,
    rows: [...page.rows, ...next.rows],
    next: next.next === before ? null : next.next,
    boundaryLimited: page.boundaryLimited || next.boundaryLimited,
  };
}

function focusRetry(button: HTMLButtonElement | null) {
  button?.focus({ preventScroll: true });
}

interface LogEntriesProps {
  readPage(signal: AbortSignal, before?: string): Promise<LogPageResult>;
  locale: string;
  t: Translate;
}

export function LogEntries({ readPage, locale, t }: LogEntriesProps) {
  const [page, setPage] = useState<FailurePage>();
  const [request, setRequest] = useState<{ before?: string }>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; before?: string; dismissed?: boolean }>();
  const [accessMessage, setAccessMessage] = useState<string>();
  const viewport = useRef<HTMLDivElement>(null);
  const boundary = useRef<HTMLDivElement>(null);
  const read = useEffectEvent(async (signal: AbortSignal, before?: string) => {
    setLoading(true);
    try {
      const result = await readPage(signal, before);
      if (signal.aborted) return;
      if (result.status === "access") {
        setPage(undefined);
        setError(undefined);
        setAccessMessage(result.message);
        return;
      }
      if (result.status === "unavailable") {
        setError({
          message: t("cloud-workspaces.logs-unavailable", "Service logs are temporarily unavailable."),
          before,
        });
        return;
      }
      const next = result.page;
      if (!before || !page) {
        setPage(next);
      } else if (!sameDeployment(page.deployment, next.deployment)) {
        throw new Error(t("cloud-workspaces.logs-deployment-changed", "The deployment changed. Refresh the logs."));
      } else {
        setPage(appendPage(page, next, before));
      }
      setError(undefined);
    } catch (failure) {
      if (signal.aborted) return;
      setPage(undefined);
      setError({ message: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  });

  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal, request.before);
    return () => controller.abort();
  }, [request]);

  const next = page?.next;
  useEffect(() => {
    if (!next || next === request.before || error || !boundary.current || !viewport.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        observer.disconnect();
        setRequest({ before: next });
      },
      { root: viewport.current, rootMargin: "0px 0px 25% 0px" },
    );
    observer.observe(boundary.current);
    return () => observer.disconnect();
  }, [next, request.before, error]);

  const formatDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" });
  const retry = error && (() => setRequest({ before: error.before }));
  return (
    <ScrollArea viewportRef={viewport} flex="1" minH="0" showHorizontalScrollbar>
      {page?.rows.length ? (
        <Table.Root size="sm" stickyHeader aria-label={t("cloud-workspaces.service-logs-title", "Service logs")}>
          <Table.Header>
            <Table.Row>
              <Table.ColumnHeader>{t("cloud-workspaces.logs-observed-at", "Observation time")}</Table.ColumnHeader>
              <Table.ColumnHeader>{t("cloud-workspaces.logs-service", "Service")}</Table.ColumnHeader>
              <Table.ColumnHeader>{t("cloud-workspaces.logs-code", "Failure code")}</Table.ColumnHeader>
              <Table.ColumnHeader>{t("cloud-workspaces.logs-cause", "Cause")}</Table.ColumnHeader>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {page.rows.map(({ timestamp, service, code, cause }, index) => (
              <Table.Row key={`${timestamp}:${service}:${index}`}>
                <Table.Cell whiteSpace="nowrap">{formatDate.format(Number(BigInt(timestamp) / 1_000_000n))}</Table.Cell>
                <Table.Cell>{service === "relay" ? "Relay" : "Account Manager"}</Table.Cell>
                <Table.Cell>{code}</Table.Cell>
                <Table.Cell>{cause ?? "—"}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      ) : null}
      {accessMessage && (
        <EmptyState title={t("cloud-workspaces.logs-access", "Log access unavailable")} description={accessMessage} />
      )}
      {!page?.rows.length && !accessMessage && !error && !loading && (
        <EmptyState title={t("cloud-workspaces.logs-empty", "No service failures in this range.")} />
      )}
      {error && (
        <Box p="md" display="grid">
          <Box
            gridArea="1 / 1"
            visibility={error.dismissed ? "hidden" : "visible"}
            aria-hidden={error.dismissed}
            inert={error.dismissed}
          >
            <MonitoringError
              message={error.message}
              t={t}
              retry={loading ? undefined : retry}
              dismiss={() => setError({ ...error, dismissed: true })}
            />
          </Box>
          {error.dismissed && (
            <Button
              ref={focusRetry}
              gridArea="1 / 1"
              justifySelf="start"
              alignSelf="end"
              m="sm"
              size="xs"
              onClick={retry}
              disabled={loading}
            >
              {t("cloud-workspaces.monitoring-retry", "Retry")}
            </Button>
          )}
        </Box>
      )}
      {loading && (
        <Text role="status" p="md" color="fg.muted">
          {t("cloud-workspaces.logs-loading", "Loading logs…")}
        </Text>
      )}
      {page?.boundaryLimited && (
        <Text p="md" color="fg.muted">
          {t("cloud-workspaces.logs-boundary", "Some failures share a timestamp and exceed the source limit.")}
        </Text>
      )}
      <Box ref={boundary} h="1" aria-hidden="true" />
    </ScrollArea>
  );
}
