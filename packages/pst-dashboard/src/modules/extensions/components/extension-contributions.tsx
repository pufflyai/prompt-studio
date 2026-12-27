import { Box, HStack, Stack, Text } from "@chakra-ui/react";
import type { LucideIcon } from "lucide-react";
import {
  Bot,
  Command,
  FileCode,
  LayoutDashboard,
  ListTree,
  MenuIcon,
  Palette,
  PanelsTopLeft,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import { contributionPreviewRows, type PublicContributionRows } from "pst-api-contracts";
import { useTranslation } from "react-i18next";
import { type ExtensionStringResolver, resolveLocalizableString } from "@/shared/extensions/extension-localization";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchCore } from "@/workbench/public/index";
import { ContributionSection } from "./contribution-section";
import { ExtensionShortcutContributions } from "./extension-shortcut-contributions";
import { CopyValue } from "./extension-source";

export interface ContributionRecordRow {
  id: string;
  title: string;
  meta?: string;
  /** CLI invocation rendered as copyable code instead of plain meta text. */
  cli?: string;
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

interface RecordListProps {
  records: ContributionRecordRow[];
}

const RecordList = (props: RecordListProps) => {
  const { records } = props;
  const { t } = useTranslation("projects");
  return (
    <Stack as="ul" gap="0" listStyleType="none">
      {records.map((record, index) => (
        <Stack
          key={`${record.id}-${index}`}
          as="li"
          direction={{ base: "column", md: "row" }}
          align={{ base: "start", md: "center" }}
          px="xs"
          py="sm"
          gap={{ base: "2xs", md: "md" }}
          borderBottomWidth="1px"
          borderColor="border.subtle"
          _last={{ borderBottomWidth: "0" }}
        >
          <Stack gap="3xs" flex="1" minW="0" maxW="full">
            <Text overflowWrap="anywhere" textStyle="label/S/medium">
              {record.title}
            </Text>
            {record.meta && (
              <Text textStyle="label/XS" color="fg.muted" overflowWrap="anywhere">
                {record.meta}
              </Text>
            )}
          </Stack>

          {record.cli && (
            <HStack gap="xs" minW="0" maxW="full">
              <Text as="code" textStyle="label/XS" fontFamily="mono" overflowWrap="anywhere">
                {record.cli}
              </Text>
              <CopyValue
                label={t("projectSettings.extensionsPanel.detail.copyFor", { name: record.title })}
                value={record.cli}
              />
            </HStack>
          )}
        </Stack>
      ))}
    </Stack>
  );
};

export interface ExtensionContributionsProps {
  workbench?: WorkbenchCore;
  resolveString?: ExtensionStringResolver;
  metadata: DashboardExtensionMetadata | undefined;
  preview?: PublicContributionRows;
  extensionId: string;
}

export const ExtensionContributions = (props: ExtensionContributionsProps) => {
  const { metadata, extensionId } = props;
  const { t } = useTranslation("projects");
  const resolveString = props.resolveString ?? resolveLocalizableString;
  const groups = buildContributionGroups(metadata, extensionId, resolveString, props.preview);

  const declared =
    props.preview?.shortcuts ?? metadata?.keybindings?.filter((record) => record.extensionId === extensionId) ?? [];
  return (
    <Stack as="section" gap="xs">
      <Text as="h2" textStyle="label/L/medium">
        {t("projectSettings.extensionsPanel.detail.included")}
      </Text>
      <Stack gap="0">
        {groups.map((group) => (
          <ContributionSection
            key={group.key}
            icon={group.icon}
            label={t(`projectSettings.extensionsPanel.detail.contributionKinds.${group.key}`)}
            count={group.rows.length}
            summary={group.rows
              .slice(0, 3)
              .map((row) => row.title)
              .join(", ")}
          >
            <Box ps={{ base: "0", md: "2xl" }} pb="sm">
              <RecordList records={group.rows} />
            </Box>
          </ContributionSection>
        ))}
        <ExtensionShortcutContributions workbench={props.workbench} declared={declared} extensionId={extensionId} />
        {!groups.length && !declared.length && (
          <Text textStyle="label/XS" color="fg.muted" paddingTop="xs">
            {t("projectSettings.extensionsPanel.detail.noContributions")}
          </Text>
        )}
      </Stack>
    </Stack>
  );
};
