import type { WorkbenchExtensionAutomationRecord } from "@pstdio/sdk/api";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { LucideIcon } from "lucide-react";
import {
  Bot,
  Check,
  Command,
  Copy,
  FileCode,
  LayoutDashboard,
  ListTree,
  MenuIcon,
  Palette,
  PanelsTopLeft,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Timer,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type ExtensionStringResolver, resolveLocalizableString } from "@/shared/extensions/extension-localization";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchCore } from "../../../workbench/model";
import { ExtensionShortcutContributions } from "./extension-shortcut-contributions";

export interface ContributionRecordRow {
  id: string;
  title: string;
  meta?: string;
  /** CLI invocation rendered as copyable code instead of plain meta text. */
  cli?: string;
  /** Keyboard chord rendered as kbd chips instead of plain meta text. */
  keys?: string;
}

interface ContributionGroup {
  key: string;
  icon: LucideIcon;
  rows: ContributionRecordRow[];
}

type MetadataRecord = { extensionId?: string; id?: string; [key: string]: unknown };

const forExtension = (records: MetadataRecord[] | undefined, extensionId: string) =>
  (records ?? []).filter((record) => record.extensionId === extensionId);

const row = (id: string, title: string, meta?: string) => ({ id, title: title || id, meta: meta || undefined });

// Flattens the workbench metadata into the design's grouped record list: one
// group per contribution kind, one row per record (title · id · placement meta).
export const buildContributionGroups = (
  metadata: DashboardExtensionMetadata | undefined,
  extensionId: string,
  resolveString: ExtensionStringResolver = resolveLocalizableString,
) => {
  const text = (value: unknown, extensionId: string) =>
    value === undefined ? "" : resolveString(value as never, extensionId);
  const groups: ContributionGroup[] = [
    {
      key: "workspaceTypes",
      icon: PanelsTopLeft,
      rows: forExtension(metadata?.workspaceTypes, extensionId).map((record) =>
        row(String(record.id), text(record.label, extensionId) || String(record.localId)),
      ),
    },
    {
      key: "harnesses",
      icon: Bot,
      rows: forExtension(metadata?.harnesses, extensionId).map((record) =>
        row(String(record.id), text(record.label, extensionId) || String(record.localId)),
      ),
    },
    {
      key: "commands",
      icon: Terminal,
      rows: forExtension(metadata?.commands, extensionId).map((record) => ({
        ...row(String(record.id), text(record.title, extensionId)),
        cli: typeof record.cliPath === "string" ? `pst ${record.cliPath}` : undefined,
      })),
    },
    {
      key: "modes",
      icon: LayoutDashboard,
      rows: forExtension(metadata?.modes, extensionId).map((record) =>
        row(String(record.id), text(record.label, extensionId)),
      ),
    },
    {
      key: "views",
      icon: PanelsTopLeft,
      rows: forExtension(metadata?.views, extensionId).map((record) =>
        row(
          String(record.id),
          text(record.title, extensionId),
          typeof record.path === "string" ? record.path : undefined,
        ),
      ),
    },
    {
      key: "placements",
      icon: LayoutDashboard,
      rows: forExtension(metadata?.placements, extensionId).map((record) =>
        row(String(record.id), String(record.region)),
      ),
    },
    {
      key: "menuContributions",
      icon: MenuIcon,
      rows: forExtension(metadata?.menuContributions, extensionId).map((record) =>
        row(
          String(record.commandId ?? record.id),
          text(record.label, extensionId),
          typeof record.slotId === "string" ? record.slotId : undefined,
        ),
      ),
    },
    {
      key: "settingsPanels",
      icon: SlidersHorizontal,
      rows: forExtension(metadata?.settingsPanels, extensionId).map((record) =>
        row(String(record.id), String((record.view as { id?: unknown }).id ?? record.id)),
      ),
    },
    {
      key: "skills",
      icon: Sparkles,
      rows: forExtension(metadata?.skills, extensionId).map((record) =>
        row(String(record.id), text(record.title, extensionId) || String(record.localId)),
      ),
    },
    {
      key: "templates",
      icon: FileCode,
      rows: forExtension(metadata?.templates, extensionId).map((record) =>
        row(String(record.id), text(record.title, extensionId) || String(record.localId)),
      ),
    },
    {
      key: "themes",
      icon: Palette,
      rows: forExtension(metadata?.themes, extensionId).map((record) =>
        row(String(record.id), text(record.title, extensionId) || String(record.localId)),
      ),
    },
    {
      key: "navigationItems",
      icon: ListTree,
      rows: forExtension(metadata?.navigationItems, extensionId).map((record) =>
        row(String(record.id), text(record.label, extensionId)),
      ),
    },
    {
      key: "navigationTrees",
      icon: ListTree,
      rows: forExtension(metadata?.navigationTrees, extensionId).map((record) =>
        row(String(record.id), String(record.id)),
      ),
    },
    {
      key: "commandPaletteResources",
      icon: Command,
      rows: forExtension(metadata?.commandPaletteResources, extensionId).map((record) =>
        row(String(record.id), text(record.label ?? record.title, extensionId)),
      ),
    },
  ];

  return groups.filter((group) => group.rows.length > 0);
};

const GroupLabel = (props: { icon: LucideIcon; label: string; count: number }) => {
  const { icon: GroupIcon, label, count } = props;
  return (
    <div
      className="dashboard-row"
      style={{
        gap: "var(--pstdio-space-xs)",
        paddingTop: "var(--pstdio-space-xl)",
        paddingBottom: "var(--pstdio-space-xs)",
      }}
    >
      <GroupIcon
        aria-hidden="true"
        style={{ width: 14, height: 14, flexShrink: 0, color: "var(--pstdio-fg-disabled)" }}
      />
      <p
        className="dashboard-label-caption"
        style={{
          fontWeight: 500,
          color: "var(--pstdio-fg-disabled)",
          textTransform: "uppercase",
          letterSpacing: "0.06em",
        }}
      >
        {label}
      </p>
      <p className="dashboard-label-caption" style={{ color: "var(--pstdio-fg-disabled)" }}>
        {count}
      </p>
    </div>
  );
};

const CopyCliButton = (props: { command: string }) => {
  const { command } = props;
  const { t } = useTranslation("projects");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <SdkButton
      data-variant="ghost"
      data-size="xs"
      aria-label={t("projectSettings.extensionsPanel.detail.copyCommand")}
      onClick={copy}
      data-testid="extension-cli-copy"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </SdkButton>
  );
};

const chordKeys = (chord: string) => chord.split("+").map((key) => key.trim());

const RecordRow = (props: { record: ContributionRecordRow; endContent?: React.ReactNode }) => {
  const { record, endContent } = props;
  return (
    <div
      data-testid="extension-contribution-row"
      className="dashboard-row"
      style={{ gap: "var(--pstdio-space-xl)", minHeight: "calc(var(--ui-spacing) * 7)" }}
    >
      <p
        className="dashboard-label-small"
        style={{
          fontWeight: 400,
          width: "240px",
          flexShrink: "0",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {record.title}
      </p>
      <p
        className="dashboard-mono-caption"
        style={{
          color: "var(--ui-muted-foreground)",
          width: "280px",
          flexShrink: "0",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {record.id}
      </p>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)", flex: "1", minWidth: 0 }}>
        {record.cli && (
          <>
            <code className="dashboard-label-caption">{record.cli}</code>
            <CopyCliButton command={record.cli} />
          </>
        )}
        {!record.cli && (
          <p
            className="dashboard-label-caption"
            style={{
              color: "var(--pstdio-fg-disabled)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {record.meta ?? ""}
          </p>
        )}
      </div>
      {record.keys && (
        <div className="dashboard-row" style={{ gap: "1px", flexShrink: "0" }}>
          {chordKeys(record.keys).map((key) => (
            <kbd key={key} style={{ fontSize: "var(--pstdio-font-small)" }}>
              {key}
            </kbd>
          ))}
        </div>
      )}
      {endContent}
    </div>
  );
};

export interface ExtensionContributionsProps {
  workbench?: WorkbenchCore;
  resolveString?: ExtensionStringResolver;
  metadata: DashboardExtensionMetadata | undefined;
  extensionId: string;
  automations: WorkbenchExtensionAutomationRecord[];
}

// Read-only documentation of everything the extension declares — enablement
// lives on the Settings tab, never here.
export const ExtensionContributions = (props: ExtensionContributionsProps) => {
  const { metadata, extensionId, automations } = props;
  const { t } = useTranslation("projects");
  const resolveString = props.resolveString ?? resolveLocalizableString;
  const groups = buildContributionGroups(metadata, extensionId, resolveString);

  return (
    <div className="dashboard-stack" style={{ gap: 0 }}>
      <ExtensionShortcutContributions workbench={props.workbench} metadata={metadata} extensionId={extensionId} />
      {automations.length > 0 && (
        <div className="dashboard-stack" style={{ gap: 0 }}>
          <GroupLabel
            icon={Timer}
            label={t("projectSettings.extensionsPanel.automations.title")}
            count={automations.length}
          />
          {automations.map((automation) => (
            <RecordRow
              key={automation.id}
              record={{
                id: automation.commandId,
                title: resolveString(automation.title, automation.extensionId),
                meta: t("projectSettings.extensionsPanel.automations.cron", { cron: automation.cron }),
              }}
            />
          ))}
        </div>
      )}

      {groups.map((group) => (
        <div key={group.key} className="dashboard-stack" style={{ gap: 0 }}>
          <GroupLabel
            icon={group.icon}
            label={t(`projectSettings.extensionsPanel.detail.contributionKinds.${group.key}`)}
            count={group.rows.length}
          />
          {group.rows.map((record, index) => (
            <RecordRow key={`${record.id}-${index}`} record={record} />
          ))}
        </div>
      ))}

      {groups.length === 0 && automations.length === 0 && (
        <p
          className="dashboard-label-caption"
          style={{ color: "var(--ui-muted-foreground)", paddingTop: "var(--pstdio-space-md)" }}
        >
          {t("projectSettings.extensionsPanel.detail.noContributions")}
        </p>
      )}
    </div>
  );
};
