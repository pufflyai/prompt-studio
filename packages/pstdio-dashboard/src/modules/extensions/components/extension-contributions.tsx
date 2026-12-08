import { Code, HStack, Icon, IconButton, Kbd, Stack, Text } from "@chakra-ui/react";
import type { WorkbenchExtensionAutomationRecord } from "@pstdio/sdk/api";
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
import { contributionPreviewRows, type PublicContributionRows } from "pstdio-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type ExtensionStringResolver, resolveLocalizableString } from "@/shared/extensions/extension-localization";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchCore } from "@/workbench/public/index";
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

const icons = {
  workspaceTypes: PanelsTopLeft,
  harnesses: Bot,
  commands: Terminal,
  modes: LayoutDashboard,
  views: PanelsTopLeft,
  placements: LayoutDashboard,
  menuContributions: MenuIcon,
  settingsPanels: SlidersHorizontal,
  skills: Sparkles,
  templates: FileCode,
  themes: Palette,
  navigationItems: ListTree,
  navigationTrees: ListTree,
  commandPaletteResources: Command,
} satisfies Record<PublicContributionRows["groups"][number]["key"], LucideIcon>;

export const buildContributionGroups = (
  metadata: DashboardExtensionMetadata | undefined,
  extensionId: string,
  resolveString: ExtensionStringResolver = resolveLocalizableString,
  preview?: PublicContributionRows,
): ContributionGroup[] =>
  (preview ?? contributionPreviewRows(metadata, extensionId)).groups.map(({ key, rows }) => ({
    key,
    icon: icons[key],
    rows: rows.map((row) => ({ ...row, title: resolveString(row.title, extensionId) || row.id })),
  }));

const GroupLabel = (props: { icon: LucideIcon; label: string; count: number }) => {
  const { icon: GroupIcon, label, count } = props;
  return (
    <HStack gap="2xs" paddingTop="md" paddingBottom="2xs">
      <Icon boxSize="3.5" color="fg.subtle">
        <GroupIcon />
      </Icon>
      <Text textStyle="label/XS/medium" color="fg.subtle" textTransform="uppercase" letterSpacing="0.06em">
        {label}
      </Text>
      <Text textStyle="label/XS" color="fg.subtle">
        {count}
      </Text>
    </HStack>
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
    <IconButton
      variant="ghost"
      size="2xs"
      aria-label={t("projectSettings.extensionsPanel.detail.copyCommand")}
      onClick={copy}
      data-testid="extension-cli-copy"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </IconButton>
  );
};

const chordKeys = (chord: string) => chord.split("+").map((key) => key.trim());

const RecordRow = (props: { record: ContributionRecordRow; endContent?: React.ReactNode }) => {
  const { record, endContent } = props;
  return (
    <HStack gap="md" minH="7" data-testid="extension-contribution-row">
      <Text textStyle="label/S/regular" w="240px" flexShrink="0" truncate>
        {record.title}
      </Text>
      <Text textStyle="label/XS" fontFamily="mono" color="fg.muted" w="280px" flexShrink="0" truncate>
        {record.id}
      </Text>
      <HStack gap="2xs" flex="1" minW="0">
        {record.cli && (
          <>
            <Code textStyle="label/XS">{record.cli}</Code>
            <CopyCliButton command={record.cli} />
          </>
        )}
        {!record.cli && (
          <Text textStyle="label/XS" color="fg.subtle" truncate>
            {record.meta ?? ""}
          </Text>
        )}
      </HStack>
      {record.keys && (
        <HStack gap="shortcut-key-gap" flexShrink="0">
          {chordKeys(record.keys).map((key) => (
            <Kbd key={key} size="sm">
              {key}
            </Kbd>
          ))}
        </HStack>
      )}
      {endContent}
    </HStack>
  );
};

export interface ExtensionContributionsProps {
  workbench?: WorkbenchCore;
  resolveString?: ExtensionStringResolver;
  metadata: DashboardExtensionMetadata | undefined;
  preview?: PublicContributionRows;
  extensionId: string;
  automations: WorkbenchExtensionAutomationRecord[];
}

// Read-only documentation of everything the extension declares — enablement
// lives on the Settings tab, never here.
export const ExtensionContributions = (props: ExtensionContributionsProps) => {
  const { metadata, extensionId, automations } = props;
  const { t } = useTranslation("projects");
  const resolveString = props.resolveString ?? resolveLocalizableString;
  const groups = buildContributionGroups(metadata, extensionId, resolveString, props.preview);

  return (
    <Stack gap="0">
      <ExtensionShortcutContributions
        workbench={props.workbench}
        metadata={metadata}
        preview={props.preview}
        extensionId={extensionId}
      />
      {automations.length > 0 && (
        <Stack gap="0">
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
        </Stack>
      )}

      {groups.map((group) => (
        <Stack key={group.key} gap="0">
          <GroupLabel
            icon={group.icon}
            label={t(`projectSettings.extensionsPanel.detail.contributionKinds.${group.key}`)}
            count={group.rows.length}
          />
          {group.rows.map((record, index) => (
            <RecordRow key={`${record.id}-${index}`} record={record} />
          ))}
        </Stack>
      ))}

      {groups.length === 0 && automations.length === 0 && !props.preview?.shortcuts.length && (
        <Text textStyle="label/XS" color="fg.muted" paddingTop="xs">
          {t("projectSettings.extensionsPanel.detail.noContributions")}
        </Text>
      )}
    </Stack>
  );
};
