import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { type ResourceRef, type ResourceRole, resourceKey } from "@pstdio/sdk/extensions";
import { AlertMessage, ScopedDialog as Dialog, ListRow, ScrollArea } from "@pstdio/ui";
import { useEffect, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { WorkbenchResourcePaletteIcon } from "../command-palette/resource-palette";
import { externalLinkIcon, isExternalLink, WorkbenchIcon } from "../shared/icon";
import { ResourceLinkPicker } from "./resource-link-picker";
import { ResourceLinkProgress } from "./resource-link-progress";
import type { ResourceLinkCandidate, ResourceLinksService } from "./resource-links-types";
import { type RelatedResourceRow, useResourceLinkRows } from "./use-resource-link-rows";

interface RelatedResourcesProps {
  resource: ResourceRef;
  service: ResourceLinksService;
  onClose(): void;
}

export const groupResourceRows = (rows: RelatedResourceRow[]) => {
  const groups = new Map<string, RelatedResourceRow[]>();
  for (const row of rows) {
    if (row.pending) continue;
    const type = row.candidate.resource.type;
    const group = groups.get(type) ?? [];
    group.push(row);
    groups.set(type, group);
  }
  return [...groups];
};

export const resourceGroupLabel = (type: string, rows: RelatedResourceRow[]) => {
  const labels = new Set(rows.map(({ candidate }) => candidate.group));
  const [label] = labels;
  return labels.size === 1 && label ? label : type.replace(/[-_]+/g, " ");
};

const RelatedResourceListRow = (props: {
  row: RelatedResourceRow;
  onOpen(candidate: ResourceLinkCandidate, placement?: "registered"): Promise<void>;
  onRemove(source: ResourceRef, target: ResourceRef): Promise<void>;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const {
    row: { edge, candidate, incoming, pending },
    onOpen,
    onRemove,
  } = props;
  const pendingLabel = pending === "unconfirmed" ? translate("unconfirmed") : translate("linking");
  const state = pending ? pendingLabel : undefined;
  const availability = state ?? (candidate.open ? undefined : "Unavailable");
  const { resource } = candidate;
  const label = resource.label ?? resource.shorthand ?? `${resource.type}: ${resource.id}`;
  const status = resource.iconLabel && !label.includes(resource.iconLabel) ? resource.iconLabel : undefined;
  return (
    <ListRow
      label={label}
      description={[incoming ? "Incoming" : "Outgoing", edge.target.role ?? "context", status, availability]
        .filter(Boolean)
        .join(" · ")}
      tooltip={`${candidate.resource.extensionId ?? "pstdio"} · ${candidate.resource.type}: ${candidate.resource.id}`}
      icon={
        <WorkbenchResourcePaletteIcon
          icon={candidate.resource.icon ?? "file-text"}
          iconLabel={candidate.resource.iconLabel}
          iconColor={candidate.resource.iconColor}
        />
      }
      endContent={externalLinkIcon(candidate.target)}
      onActivate={
        candidate.open
          ? () => {
              void onOpen(candidate);
            }
          : undefined
      }
      actionsVisibility="always"
      actions={
        pending
          ? []
          : [
              {
                id: "resource-actions",
                label: translate("linkActions"),
                icon: <WorkbenchIcon name="ellipsis" />,
                menuItems: [
                  {
                    id: "open",
                    label: translate("openResource"),
                    icon: <WorkbenchIcon name={isExternalLink(candidate.target) ? "arrow-up-right" : "arrow-right"} />,
                    disabled: !candidate.open,
                    onAction: () => void onOpen(candidate),
                  },
                  ...(candidate.fallbackLabel
                    ? [
                        {
                          id: "open-registered",
                          label: candidate.fallbackLabel,
                          icon: <WorkbenchIcon name="panels-top-left" />,
                          disabled: !candidate.open,
                          onAction: () => void onOpen(candidate, "registered"),
                        },
                      ]
                    : []),
                  {
                    id: "remove",
                    label: translate("removeLink"),
                    icon: <WorkbenchIcon name="unlink" />,
                    onAction: () => void onRemove(edge.source, edge.target),
                  },
                ],
              },
            ]
      }
    />
  );
};

const ResourceLinkPagination = (props: {
  cursor?: string;
  nextCursor?: string;
  loading: boolean;
  onChange(cursor?: string): void;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { cursor, nextCursor, loading, onChange } = props;
  if (!cursor && !nextCursor) return null;
  return (
    <HStack>
      {cursor ? (
        <Button variant="ghost" onClick={() => onChange()} disabled={loading}>
          {translate("firstPage")}
        </Button>
      ) : null}
      {nextCursor ? (
        <Button variant="ghost" onClick={() => onChange(nextCursor)} disabled={loading}>
          {translate("moreResources")}
        </Button>
      ) : null}
    </HStack>
  );
};

export const RelatedResources = (props: RelatedResourcesProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { resource, service, onClose } = props;
  const [cursor, setCursor] = useState<string>();
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const adding = useRef(false);
  const { rows, changes, nextCursor, loading, readError, refresh } = useResourceLinkRows(service, resource, cursor);
  useEffect(() => {
    const signal = service.retirementSignal;
    if (!signal) return;
    if (signal.aborted) {
      onClose();
      return;
    }
    signal.addEventListener("abort", onClose, { once: true });
    return () => signal.removeEventListener("abort", onClose);
  }, [service, onClose]);
  const key = resourceKey(resource);
  const unconfirmed = changes.some(({ status }) => status === "unknown" || status === "unconfirmed");
  const pending = changes.some(({ status }) => status === "queued" || status === "writing" || status === "reconciling");

  const failure = error ?? readError;
  const empty = !rows.length && !(loading || failure || pending || unconfirmed);
  const run = async (action: () => Promise<void>) => {
    setError(undefined);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const update = (action: () => Promise<void>) =>
    run(async () => {
      await action();
      if (!service.changes) refresh();
    });
  const add = async (candidate: ResourceLinkCandidate, role: ResourceRole) => {
    if (adding.current) return;
    adding.current = true;
    setBusy(true);
    setCursor(undefined);
    try {
      await update(async () => {
        await service.add(resource, [{ ...candidate.resource, role }]);
        setPicker(false);
      });
    } finally {
      adding.current = false;
      setBusy(false);
    }
  };
  const remove = (source: ResourceRef, target: ResourceRef) => update(() => service.remove(source, [target]));
  const open = (candidate: ResourceLinkCandidate, placement?: "registered") =>
    run(async () => {
      await candidate.open?.(placement, resource);
      onClose();
    });
  return (
    <>
      <Dialog.Header textAlign="start">
        <Dialog.Title>{picker ? translate("linkResource") : translate("relatedResources")}</Dialog.Title>
      </Dialog.Header>
      <Dialog.Body textAlign="start">
        <Stack gap="3">
          <ListRow
            label={resource.label ?? resource.shorthand ?? resource.id}
            icon={<WorkbenchIcon name={resource.icon ?? "link"} />}
            actionsVisibility="always"
            actions={
              picker
                ? []
                : [
                    {
                      id: "links",
                      label: translate("relatedResourceActions"),
                      icon: <WorkbenchIcon name="ellipsis" />,
                      disabled: busy,
                      menuItems: [
                        {
                          id: "link",
                          label: translate("linkResource"),
                          icon: <WorkbenchIcon name="link" />,
                          onAction: () => setPicker(true),
                        },
                      ],
                    },
                  ]
            }
          />
          {failure ? <AlertMessage status="error" title={failure} /> : null}
          <ResourceLinkProgress pending={pending} unconfirmed={unconfirmed} />
          {rows.some((row) => row.pending) ? (
            <ScrollArea maxH="40" aria-label={translate("pendingLinks")}>
              {rows
                .filter((row) => row.pending)
                .map((row) => (
                  <RelatedResourceListRow
                    key={JSON.stringify([resourceKey(row.edge.source), resourceKey(row.edge.target)])}
                    row={row}
                    onOpen={open}
                    onRemove={remove}
                  />
                ))}
            </ScrollArea>
          ) : null}
          {picker ? (
            <ResourceLinkPicker
              service={service}
              excludeKey={key}
              busy={busy}
              onCancel={() => setPicker(false)}
              onSelect={add}
            />
          ) : (
            <>
              {loading ? (
                <Text color="fg.muted" textStyle="sm">
                  {translate("loadingResources")}
                </Text>
              ) : null}
              {empty ? (
                <Text color="fg.muted" textStyle="sm">
                  {cursor ? translate("noRelatedOnPage") : translate("noRelatedYet")}
                </Text>
              ) : null}
              <ScrollArea maxH="80">
                {groupResourceRows(rows).map(([type, group]) => (
                  <details key={type} open>
                    <Text
                      as="summary"
                      cursor="pointer"
                      textStyle="xs"
                      color="fg.muted"
                      textTransform="uppercase"
                      py="2"
                    >
                      {resourceGroupLabel(type, group)}
                    </Text>
                    {group.map((row) => (
                      <RelatedResourceListRow
                        key={JSON.stringify([resourceKey(row.edge.source), resourceKey(row.edge.target)])}
                        row={row}
                        onOpen={open}
                        onRemove={remove}
                      />
                    ))}
                  </details>
                ))}
              </ScrollArea>
              <ResourceLinkPagination cursor={cursor} nextCursor={nextCursor} loading={loading} onChange={setCursor} />
            </>
          )}
        </Stack>
      </Dialog.Body>
    </>
  );
};
