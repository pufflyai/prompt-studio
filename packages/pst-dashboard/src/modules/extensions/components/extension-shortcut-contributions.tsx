import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ListRow, PaletteShortcut } from "@pstdio/ui";
import { Keyboard } from "lucide-react";
import type { PublicContributionRows } from "pst-api-contracts";
import { useContext } from "react";
import { workbenchText } from "@/i18n/workbench-text";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getKeybindingSteps, type WorkbenchCore } from "@/workbench/public/index";
import { useShortcutCatalog, WorkbenchShortcutKeys } from "@/workbench/public/react";
import { ContributionSection } from "./contribution-section";
import { DetailContext } from "./extensions-dialog-header";

interface ShortcutProps {
  workbench?: WorkbenchCore;
  declared: PublicContributionRows["shortcuts"];
  extensionId: string;
}

const EffectiveShortcuts = (props: ShortcutProps & { workbench: WorkbenchCore }) => {
  const { workbench, extensionId } = props;
  const { catalog } = useShortcutCatalog(workbench);
  const openingChord = getKeybindingSteps(
    catalog.find((entry) => entry.id === "workbench.keyboard.leader")?.binding.keybinding ?? "",
  ).join(" ");
  const shortcuts = catalog.filter((shortcut) => shortcut.binding.sourceExtensionId === extensionId);
  const { returnToShortcuts } = useContext(DetailContext);
  const fallback = shortcuts.length ? [] : props.declared;
  return (
    <ContributionSection
      icon={Keyboard}
      defaultOpen={returnToShortcuts}
      label={workbenchText("keyboardShortcuts")}
      count={shortcuts.length || fallback.length}
      summary={shortcuts
        .slice(0, 3)
        .map((item) => item.label)
        .join(", ")}
    >
      <Stack gap="0">
        <DeclaredShortcuts declared={fallback} />
        {shortcuts.map((shortcut) => (
          <ListRow
            key={shortcut.id}
            variant="full-width"
            label={shortcut.label}
            description={`${shortcut.binding.targetScope ?? "project"}${shortcut.binding.sticky ? " · Sticky" : ""}${shortcut.disabled ? " · Inactive" : ""}`}
            endContent={<WorkbenchShortcutKeys shortcut={shortcut} openingChord={openingChord} catalog={catalog} />}
          />
        ))}
        <Button
          data-extension-action="shortcuts"
          alignSelf="start"
          size="sm"
          variant="ghost"
          onClick={() => void workbench.commands.executeCommand(dashboardCommandIds.openShortcuts, { extensionId })}
        >
          View all shortcuts
        </Button>
      </Stack>
    </ContributionSection>
  );
};

const DeclaredShortcuts = ({ declared }: Pick<ShortcutProps, "declared">) =>
  declared.map((record) => (
    <ListRow
      key={record.id}
      variant="full-width"
      label={record.id}
      description={`${record.layer ?? "Direct"} · ${record.targetScope ?? "project"}${record.sticky ? " · Sticky" : ""}`}
      endContent={
        <HStack gap="xs">
          <PaletteShortcut binding={record.key} />
          {Object.entries(record.platformOverrides ?? {}).map(([platform, key]) => (
            <Text key={platform} textStyle="label/XS/regular">
              {platform}: {key}
            </Text>
          ))}
        </HStack>
      }
    />
  ));

export const ExtensionShortcutContributions = (props: ShortcutProps) => {
  const { declared, workbench } = props;
  if (workbench) return <EffectiveShortcuts {...props} workbench={workbench} />;
  if (!declared.length) return null;
  return (
    <ContributionSection
      icon={Keyboard}
      label={workbenchText("keyboardShortcuts")}
      count={declared.length}
      summary={declared
        .slice(0, 3)
        .map((item) => item.key)
        .join(", ")}
    >
      <DeclaredShortcuts declared={declared} />
    </ContributionSection>
  );
};
