import { type ResourceRef, type ResourceRole, resourceKey } from "@pstdio/sdk/extensions";
import { AlertMessage, ListRow } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { DialogTitle } from "@ui-sdk/react/dialog";
import { useEffect, useRef, useState } from "react";
import { WorkbenchIcon } from "../shared/icon";
import { ResourceLinkPicker } from "./resource-link-picker";
import { ResourceLinkProgress } from "./resource-link-progress";
import { ResourceLinksScrollArea } from "./resource-links-scroll-area";
import type { ResourceLinkCandidate, ResourceLinksService } from "./resource-links-types";
import { type RelatedResourceRow, useResourceLinkRows } from "./use-resource-link-rows";

interface RelatedResourcesProps {
  resource: ResourceRef;
  service: ResourceLinksService;
  onClose(): void;
}

const RelatedResourceListRow = (props: {
  row: RelatedResourceRow;
  onOpen(candidate: ResourceLinkCandidate, placement?: "registered"): Promise<void>;
  onRemove(source: ResourceRef, target: ResourceRef): Promise<void>;
}) => {
  const {
    row: { edge, candidate, incoming, pending },
    onOpen,
    onRemove,
  } = props;
  const pendingLabel = pending === "unconfirmed" ? "Unconfirmed" : "Linking…";
  const state = pending ? pendingLabel : undefined;
  const availability = state ?? (candidate.open ? undefined : "Unavailable");
  return (
    <ListRow
      label={
        candidate.resource.label ??
        candidate.resource.shorthand ??
        `${candidate.resource.type}: ${candidate.resource.id}`
      }
      description={[incoming ? "Incoming" : "Outgoing", edge.target.role ?? "context", availability]
        .filter(Boolean)
        .join(" · ")}
      tooltip={`${candidate.resource.extensionId ?? "pstdio"} · ${candidate.resource.type}: ${candidate.resource.id}`}
      icon={<WorkbenchIcon name={candidate.resource.icon ?? "file-text"} />}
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
                label: "Link actions",
                icon: <WorkbenchIcon name="ellipsis" />,
                menuItems: [
                  {
                    id: "open",
                    label: "Open resource",
                    icon: <WorkbenchIcon name="arrow-up-right" />,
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
                    label: "Remove link",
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
  const { cursor, nextCursor, loading, onChange } = props;
  if (!cursor && !nextCursor) return null;
  return (
    <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
      {cursor ? (
        <SdkButton data-variant="ghost" onClick={() => onChange()} disabled={loading}>
          First page
        </SdkButton>
      ) : null}
      {nextCursor ? (
        <SdkButton data-variant="ghost" onClick={() => onChange(nextCursor)} disabled={loading}>
          More resources
        </SdkButton>
      ) : null}
    </div>
  );
};

export const RelatedResources = (props: RelatedResourcesProps) => {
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
      <header className="workbench-dialog-header">
        <DialogTitle>{picker ? "Link resource" : "Related resources"}</DialogTitle>
      </header>
      <div className="workbench-dialog-body">
        <div className="dashboard-stack" style={{ gap: "calc(var(--ui-spacing) * 3)" }}>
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
                      label: "Related resource actions",
                      icon: <WorkbenchIcon name="ellipsis" />,
                      disabled: busy,
                      menuItems: [
                        {
                          id: "link",
                          label: "Link resource",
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
            <ResourceLinksScrollArea maxHeight="10rem" aria-label="Pending links">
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
            </ResourceLinksScrollArea>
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
                <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)" }}>
                  Loading resources…
                </p>
              ) : null}
              {empty ? (
                <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)" }}>
                  {cursor ? "No related resources on this page." : "No related resources yet."}
                </p>
              ) : null}
              <ResourceLinksScrollArea maxHeight="20rem">
                {rows
                  .filter((row) => !row.pending)
                  .map((row) => (
                    <RelatedResourceListRow
                      key={JSON.stringify([resourceKey(row.edge.source), resourceKey(row.edge.target)])}
                      row={row}
                      onOpen={open}
                      onRemove={remove}
                    />
                  ))}
              </ResourceLinksScrollArea>
              <ResourceLinkPagination cursor={cursor} nextCursor={nextCursor} loading={loading} onChange={setCursor} />
            </>
          )}
        </div>
      </div>
    </>
  );
};
