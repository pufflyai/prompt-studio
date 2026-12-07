import { ListRow, PaletteShortcut } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { dashboardCommandIds } from "@/shared/app/commands";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import { getKeybindingSteps, type WorkbenchCore } from "../../../workbench/model";
import { WorkbenchShortcutKeys } from "../../../workbench/shell/keybindings/shortcut-keys";
import { useShortcutCatalog } from "../../../workbench/shell/keybindings/use-shortcut-catalog";

const EffectiveShortcuts = (props: { workbench: WorkbenchCore; extensionId: string }) => {
  const { workbench, extensionId } = props;
  const { catalog } = useShortcutCatalog(workbench);
  const openingChord = getKeybindingSteps(
    catalog.find((entry) => entry.id === "workbench.keyboard.leader")?.binding.keybinding ?? "",
  ).join(" ");
  const shortcuts = catalog.filter((shortcut) => shortcut.binding.sourceExtensionId === extensionId);
  return (
    <div className="dashboard-stack" style={{ gap: 0 }}>
      {shortcuts.map((shortcut) => (
        <ListRow
          key={shortcut.id}
          variant="full-width"
          label={shortcut.label}
          description={`${shortcut.binding.targetScope ?? "project"}${shortcut.binding.sticky ? " · Sticky" : ""}${shortcut.disabled ? " · Inactive" : ""}`}
          endContent={<WorkbenchShortcutKeys shortcut={shortcut} openingChord={openingChord} catalog={catalog} />}
        />
      ))}
      <SdkButton
        data-size="sm"
        data-variant="ghost"
        onClick={() => void workbench.commands.executeCommand(dashboardCommandIds.openShortcuts, { extensionId })}
        style={{ alignSelf: "start" }}
      >
        View all shortcuts
      </SdkButton>
    </div>
  );
};

export const ExtensionShortcutContributions = (props: {
  workbench?: WorkbenchCore;
  metadata: DashboardExtensionMetadata | undefined;
  extensionId: string;
}) => {
  const { workbench, metadata, extensionId } = props;
  const declared = metadata?.keybindings?.filter((record) => record.extensionId === extensionId) ?? [];
  if (!declared.length && !workbench) return null;
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", paddingTop: "var(--pstdio-space-xl)" }}>
      <p className="dashboard-label-caption" style={{ fontWeight: 500, color: "var(--ui-muted-foreground)" }}>
        Keyboard shortcuts
      </p>
      {!workbench
        ? declared.map((record) => (
            <ListRow
              key={record.id}
              variant="full-width"
              label={record.id}
              description={`${record.layer ?? "Direct"} · ${record.targetScope ?? "project"}${record.sticky ? " · Sticky" : ""}`}
              endContent={
                <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
                  <PaletteShortcut binding={record.key} />
                  {Object.entries(record.platformOverrides ?? {}).map(([platform, key]) => (
                    <p key={platform} className="dashboard-label-caption" style={{ fontWeight: 400 }}>
                      {platform}: {key}
                    </p>
                  ))}
                </div>
              }
            />
          ))
        : null}
      {workbench ? <EffectiveShortcuts workbench={workbench} extensionId={extensionId} /> : null}
    </div>
  );
};
