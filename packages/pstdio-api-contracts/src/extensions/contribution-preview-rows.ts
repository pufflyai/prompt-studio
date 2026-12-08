import type { LocalizableString } from "./common";
import type { PublicContributionRows } from "./contribution-preview";
import type { WorkbenchExtensionMetadata } from "./workbench-metadata";

export const contributionPreviewRows = (
  metadata: WorkbenchExtensionMetadata | undefined,
  extensionId: string,
): PublicContributionRows => {
  const owned = <T extends { extensionId: string }>(records: T[] | undefined) =>
    (records ?? []).filter((record) => record.extensionId === extensionId);
  const row = (id: string, title?: LocalizableString, meta?: string) => ({ id, title: title || id, meta });
  const groups: PublicContributionRows["groups"] = [
    {
      key: "workspaceTypes",
      rows: owned(metadata?.workspaceTypes).map(({ id, label, localId }) => row(id, label || localId)),
    },
    {
      key: "harnesses",
      rows: owned(metadata?.harnesses).map(({ id, label, localId }) => row(id, label || localId)),
    },
    {
      key: "commands",
      rows: owned(metadata?.commands).map(({ id, title, cliPath }) => ({
        ...row(id, title),
        cli: cliPath ? `pst ${cliPath}` : undefined,
      })),
    },
    { key: "modes", rows: owned(metadata?.modes).map(({ id, label }) => row(id, label)) },
    { key: "views", rows: owned(metadata?.views).map(({ id, title }) => row(id, title)) },
    { key: "placements", rows: owned(metadata?.placements).map(({ id, region }) => row(id, region)) },
    {
      key: "menuContributions",
      rows: owned(metadata?.menuContributions).map(({ id, commandId, label, slotId }) =>
        row(commandId ?? id, label, slotId),
      ),
    },
    { key: "settingsPanels", rows: owned(metadata?.settingsPanels).map(({ id, view }) => row(id, view.id)) },
    {
      key: "skills",
      rows: owned(metadata?.skills).map(({ id, title, localId }) => row(id, title || localId)),
    },
    {
      key: "templates",
      rows: owned(metadata?.templates).map(({ id, title, localId }) => row(id, title || localId)),
    },
    {
      key: "themes",
      rows: owned(metadata?.themes).map(({ id, title, localId }) => row(id, title || localId)),
    },
    { key: "navigationItems", rows: owned(metadata?.navigationItems).map(({ id, label }) => row(id, label)) },
    { key: "navigationTrees", rows: owned(metadata?.navigationTrees).map(({ id }) => row(id)) },
    {
      key: "commandPaletteResources",
      rows: owned(metadata?.commandPaletteResources).map(({ id, title }) => row(id, title)),
    },
  ];
  return {
    groups: groups.filter((group) => group.rows.length > 0),
    shortcuts: owned(metadata?.keybindings).map(({ id, key, layer, targetScope, sticky, platformOverrides }) => ({
      id,
      key,
      layer,
      targetScope,
      sticky,
      platformOverrides,
    })),
  };
};
