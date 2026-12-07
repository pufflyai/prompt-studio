import { type ResourceRole, resourceKey } from "@pstdio/sdk/extensions";
import { AlertMessage, ListRow, useUiPortalContainer } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useState } from "react";
import { BusyButton } from "../../../shared/components/busy-button";
import { WorkbenchIcon } from "../shared/icon";
import { ResourceLinksScrollArea } from "./resource-links-scroll-area";
import type { ResourceLinkCandidate, ResourceLinksService } from "./resource-links-types";

interface ResourceLinkPickerProps {
  service: ResourceLinksService;
  excludeKey: string;
  busy: boolean;
  onCancel(): void;
  onSelect(candidate: ResourceLinkCandidate, role: ResourceRole): Promise<void>;
}

export const ResourceLinkPicker = (props: ResourceLinkPickerProps) => {
  const { service, excludeKey, busy, onCancel, onSelect } = props;
  const menuContainer = useUiPortalContainer();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ResourceLinkCandidate[]>([]);
  const [selected, setSelected] = useState<ResourceLinkCandidate>();
  const [role, setRole] = useState<ResourceRole>("context");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [revision, setRevision] = useState(0);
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
    setLoading(true);
    setError(undefined);
    const timer = setTimeout(() => {
      void service
        .search(query, controller.signal)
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
          if (!cancelled) setLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [service, query, excludeKey, revision]);
  return (
    <div className="dashboard-stack" style={{ gap: "calc(var(--ui-spacing) * 3)", textAlign: "start" }}>
      <SdkInput
        data-size="sm"
        aria-label="Search resources"
        placeholder="Search resources…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setSelected(undefined);
          setResults([]);
        }}
        autoFocus
      />
      {error ? <AlertMessage status="error" title={error} /> : null}
      <ResourceLinksScrollArea maxHeight="16rem">
        {loading ? (
          <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)" }}>
            Searching…
          </p>
        ) : null}
        {!loading && !results.length ? (
          <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)" }}>
            No resources found.
          </p>
        ) : null}
        {results.map((item) => (
          <ListRow
            key={resourceKey(item.resource)}
            label={item.resource.label ?? item.resource.shorthand ?? item.resource.id}
            description={item.description}
            icon={<WorkbenchIcon name={item.resource.icon ?? "file-text"} />}
            isSelected={selected === item}
            onActivate={() => {
              if (!loading && !busy) setSelected(item);
            }}
          />
        ))}
      </ResourceLinksScrollArea>
      <Menu container={menuContainer}>
        <MenuTrigger render={<SdkButton data-variant="outline" data-size="sm" style={{ alignSelf: "start" }} />}>
          Purpose: {role}
          <WorkbenchIcon name="chevron-down" />
        </MenuTrigger>
        <MenuContent align="start">
          {(["primary", "context", "source", "result"] as const).map((value) => (
            <MenuItem key={value} value={value} onSelect={() => setRole(value)}>
              {value}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "flex-start" }}>
        <SdkButton data-variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </SdkButton>
        <BusyButton
          disabled={!selected || busy || loading}
          onClick={() => selected && void onSelect(selected, role)}
          busy={busy}
        >
          Link
        </BusyButton>
      </div>
    </div>
  );
};
