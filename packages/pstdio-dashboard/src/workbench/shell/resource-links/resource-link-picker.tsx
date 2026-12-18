import { Button, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { type ResourceRole, resourceKey } from "@pstdio/sdk/extensions";
import { AlertMessage, ListRow, ScopedMenu as Menu, ScrollArea } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { WorkbenchResourcePaletteIcon } from "../command-palette/resource-palette";
import { externalLinkIcon, isExternalLink, WorkbenchIcon } from "../shared/icon";
import { useLiveResourceRefresh } from "../shared/use-live-resource-refresh";
import type { ResourceLinkCandidate, ResourceLinksService } from "./resource-links-types";

interface ResourceLinkPickerProps {
  service: ResourceLinksService;
  excludeKey: string;
  busy: boolean;
  onCancel(): void;
  onSelect(candidate: ResourceLinkCandidate, role: ResourceRole): Promise<void>;
}

export const ResourceLinkPicker = (props: ResourceLinkPickerProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { service, excludeKey, busy, onCancel, onSelect } = props;
  const [liveScope] = useState({});
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ResourceLinkCandidate[]>([]);
  const [selected, setSelected] = useState<ResourceLinkCandidate>();
  const [role, setRole] = useState<ResourceRole>("context");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  useLiveResourceRefresh(
    !busy && !refreshing && results.some((item) => isExternalLink(item.target) && item.indicator),
    () => setRevision((value) => value + 1),
  );
  useEffect(
    () =>
      service.subscribe(() => {
        setRevision((value) => value + 1);
      }),
    [service],
  );
  useEffect(() => {
    void revision;
    let cancelled = false;
    const controller = new AbortController();
    setRefreshing(true);
    setError(undefined);
    const timer = setTimeout(() => {
      void service
        .search(query, controller.signal, { liveScope, next: new Map() })
        .then((items) => {
          if (cancelled) return;
          const next = items.filter((item) => resourceKey(item.resource) !== excludeKey);
          setResults(next);
          setSelected(
            (selected) =>
              selected && next.find((item) => resourceKey(item.resource) === resourceKey(selected.resource)),
          );
        })
        .catch((cause: unknown) => {
          if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
            setRefreshing(false);
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [service, query, excludeKey, revision, liveScope]);
  return (
    <Stack gap="3" textAlign="start">
      <Input
        size="sm"
        aria-label={translate("searchResources")}
        placeholder={translate("searchResourcesPlaceholder")}
        value={query}
        onChange={(event) => {
          setLoading(true);
          setQuery(event.target.value);
          setSelected(undefined);
          setResults([]);
        }}
        autoFocus
      />
      {error ? <AlertMessage status="error" title={error} /> : null}
      <ScrollArea maxH="64">
        {loading ? (
          <Text color="fg.muted" textStyle="sm">
            {translate("searching")}
          </Text>
        ) : null}
        {!loading && !results.length ? (
          <Text color="fg.muted" textStyle="sm">
            {translate("noResources")}
          </Text>
        ) : null}
        {results.map((item) => (
          <ListRow
            key={resourceKey(item.resource)}
            label={item.resource.label ?? item.resource.shorthand ?? item.resource.id}
            description={item.description}
            icon={
              <WorkbenchResourcePaletteIcon
                icon={item.resource.icon ?? "file-text"}
                iconLabel={item.resource.iconLabel}
                iconColor={item.resource.iconColor}
                indicator={item.indicator}
              />
            }
            endContent={externalLinkIcon(item.target)}
            isSelected={selected === item}
            onActivate={() => {
              if (!loading && !busy) setSelected(item);
            }}
          />
        ))}
      </ScrollArea>
      <Menu.Root>
        <Menu.Trigger asChild>
          <Button variant="outline" size="sm" alignSelf="start">
            {translate("purpose")} {role}
            <WorkbenchIcon name="chevron-down" />
          </Button>
        </Menu.Trigger>
        <Menu.Positioner>
          <Menu.Content>
            {(["primary", "context", "source", "result"] as const).map((value) => (
              <Menu.Item key={value} value={value} onClick={() => setRole(value)}>
                {value}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>
      <HStack justify="flex-start">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {translate("cancel")}
        </Button>
        <Button
          disabled={!selected || busy || loading}
          loading={busy}
          onClick={() => selected && void onSelect(selected, role)}
        >
          {translate("link")}
        </Button>
      </HStack>
    </Stack>
  );
};
