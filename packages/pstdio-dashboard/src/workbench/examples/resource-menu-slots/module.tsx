import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { Badge } from "@pstdio/ui-core/components";
import {
  buildWorkbenchExtensionMenuRegistrations,
  emptyWorkbenchExtensionMetadata,
} from "../../extension-host/contributions/extension-contributions";

const resourceKinds = [
  { id: "note", label: "Note", slotId: "note.headerPrimary" },
  { id: "incident", label: "Incident", slotId: "incident.context" },
] as const;

const metadata = {
  ...emptyWorkbenchExtensionMetadata,
  commands: resourceKinds.map((kind) => ({
    id: `example.command.${kind.id}`,
    extensionId: "example.resources",
    title: `Open ${kind.label.toLowerCase()}`,
  })),
  menuContributions: [
    ...resourceKinds.map((kind) => ({
      id: `example.menu.${kind.id}`,
      extensionId: "example.resources",
      commandId: `example.command.${kind.id}`,
      slotId: kind.slotId,
      label: `Open ${kind.label.toLowerCase()}`,
    })),
    {
      id: "example.menu.unknown",
      extensionId: "example.resources",
      commandId: "example.command.note",
      slotId: "unknown.headerPrimary",
      label: "Unknown action",
    },
  ],
} satisfies WorkbenchExtensionMetadata;

const result = buildWorkbenchExtensionMenuRegistrations({
  metadata,
  menuSlotsById: new Map([
    ["note.headerPrimary", { menuPath: ["example", "note", "header"], group: "primary" }],
    ["incident.context", { menuPath: ["example", "incident", "context"] }],
  ]),
});

const ResourceCard = (props: { id: string; label: string; slotId: string }) => {
  const { id, label, slotId } = props;
  const registration = result.registrations.find((item) => item.contribution.slotId === slotId);
  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-lg)",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--ui-border)",
        borderRadius: "var(--ui-radius)",
        padding: "var(--pstdio-space-xl)",
        flex: "1",
      }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
          {label}
        </p>
        <Badge>{id}</Badge>
      </div>
      <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
        {slotId}
      </p>
      <div
        style={{
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--ui-border)",
          borderRadius: "var(--ui-radius)",
          padding: "var(--pstdio-space-lg)",
        }}
      >
        <p className="dashboard-text-small" style={{ fontWeight: 500 }}>
          {registration?.menuItem.label}
        </p>
        <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          {registration?.menuPath.join(" / ")}
        </p>
      </div>
    </div>
  );
};

export const ResourceMenuSlotsExample = () => (
  <div
    className="dashboard-stack"
    style={{
      gap: "var(--pstdio-space-xl)",
      padding: "var(--pstdio-space-2xl)",
      backgroundColor: "var(--ui-background)",
      minHeight: "100vh",
    }}
  >
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
      <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
        Resource menu slots
      </p>
      <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
        Each resource kind owns its action placement. Missing targets stay visible as warnings.
      </p>
    </div>
    <div style={{ display: "flex", alignItems: "stretch", gap: "var(--pstdio-space-xl)" }}>
      {resourceKinds.map((kind) => (
        <ResourceCard key={kind.id} {...kind} />
      ))}
    </div>
    {result.unresolved.map((item) => (
      <div
        key={item.contribution.id}
        style={{
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-fg-warning)",
          borderRadius: "var(--ui-radius)",
          padding: "var(--pstdio-space-lg)",
        }}
      >
        <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
          Unresolved target
        </p>
        <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          {item.targetId}
        </p>
      </div>
    ))}
  </div>
);
