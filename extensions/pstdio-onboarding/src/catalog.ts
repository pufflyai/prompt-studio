import { Code2, SquareKanban } from "lucide-react";
import type { ComponentType } from "react";
import { type OnboardingHarness, type OnboardingInfo, type OnboardingWorkArea, onboardingExtensions } from "./types";

export const harnessChoices: { id: OnboardingHarness; name: string }[] = [
  { id: "codex", name: "Codex" },
  { id: "open-code", name: "OpenCode" },
  { id: "claude-code", name: "Claude Code" },
  { id: "pi", name: "Pi" },
];
type HarnessIconEntry = { extensionId?: string; icon?: string | null; displayName?: string };
export const resolveHarnessIcons = (inventory?: {
  extensions: readonly HarnessIconEntry[];
  marketplace: readonly HarnessIconEntry[];
}) => {
  const icons: Partial<Record<OnboardingHarness, string>> = {};
  const entries = [...(inventory?.extensions ?? []), ...(inventory?.marketplace ?? [])];
  for (const { id } of harnessChoices) {
    const entry = entries.find(({ extensionId, icon }) => extensionId === `pstdio.harness-${id}` && icon);
    if (entry?.icon) icons[id] = entry.icon;
  }
  return icons;
};

export const workChoices: { id: OnboardingWorkArea; key: string; icon: ComponentType }[] = [
  { id: "coding", key: "coding", icon: Code2 },
  { id: "planning", key: "planning", icon: SquareKanban },
];
type ExtensionChoice = { name: string; icon?: string | null };
const extensions: Record<string, ExtensionChoice> = {
  home: { name: "Home" },
  "session-browser": { name: "Sessions" },
  onboarding: { name: "Onboarding" },
  "base-themes": { name: "Themes" },
  skills: { name: "Prompt Studio Skills" },
  "pstdio-skill-browser": { name: "Skill Browser" },
  workspaces: { name: "Workspaces" },
  "pstdio-terminal": { name: "Terminal" },
  planner: { name: "Project Planner" },
  reports: { name: "Agent Reports" },
  artifacts: { name: "Artifacts" },
  notes: { name: "Notes" },
};
export const resolveExtensionChoices = (inventory?: Parameters<typeof resolveHarnessIcons>[0]) =>
  Object.fromEntries([
    ...Object.entries(extensions).flatMap(([name, fallback]) => {
      const id = `pstdio.${name}`;
      const installed = inventory?.extensions.find((entry) => entry.extensionId === id);
      const catalog = inventory?.marketplace.find((entry) => entry.extensionId === id);
      const value = {
        name: catalog?.displayName ?? installed?.displayName ?? fallback.name,
        icon: installed?.icon || catalog?.icon || undefined,
      };
      return [
        [name, value],
        [id, value],
      ];
    }),
    ...(inventory?.marketplace ?? [])
      .filter((entry) => entry.extensionId)
      .map((entry) => [
        entry.extensionId!,
        { name: entry.displayName ?? entry.extensionId!, icon: entry.icon || undefined },
      ]),
  ]);

type ExtensionEntry = { displayName: string; icon?: string | null; extensionPack?: readonly string[] };
export interface WorkExtensionInventory {
  extensions: readonly (ExtensionEntry & { extensionId: string; installName: string; enabled: boolean })[];
  marketplace: readonly (ExtensionEntry & { extensionId?: string; installName: string; installed?: boolean })[];
}

const isHarness = (id?: string) => id?.startsWith("pstdio.harness-");

export const resolveWorkExtensionSections = (
  selected: readonly OnboardingWorkArea[],
  inventory: WorkExtensionInventory,
  packs?: OnboardingInfo["packs"],
) => {
  const choices = resolveExtensionChoices(inventory);
  const membersByPack = new Map<string, readonly string[]>();
  for (const entry of [...inventory.extensions, ...inventory.marketplace]) {
    if (entry.extensionId && entry.extensionPack?.length) membersByPack.set(entry.extensionId, entry.extensionPack);
  }
  const selectedIds = new Set(onboardingExtensions(selected, packs));
  // Visiting newly added IDs also expands nested packs and deduplicates shared members.
  for (const id of selectedIds) {
    for (const member of membersByPack.get(id) ?? []) selectedIds.add(member);
  }
  const installed = new Map<string, WorkExtensionInventory["extensions"][number]>();
  for (const entry of inventory.extensions) {
    if (isHarness(entry.extensionId) || membersByPack.has(entry.extensionId)) continue;
    if (entry.enabled || !installed.has(entry.extensionId)) installed.set(entry.extensionId, entry);
  }
  const toAdd = new Map<string, ExtensionChoice>([
    ...[...installed.values()]
      .filter(({ enabled }) => enabled)
      .map(({ extensionId, displayName, icon }) => [extensionId, { name: displayName, icon }] as const),
    ...[...selectedIds]
      .filter((id) => !membersByPack.has(id) && !installed.get(id)?.enabled)
      .map((id) => [id, choices[id] ?? { name: id }] as const),
  ]);
  const installedNames = new Set([...installed.values()].map(({ installName }) => installName));
  return {
    extensionsToAdd: [...toAdd].map(([key, choice]) => ({ key, ...choice })),
    installedExtensions: [...installed.values()]
      .filter(({ extensionId }) => !toAdd.has(extensionId))
      .map(({ extensionId, displayName, icon }) => ({ key: extensionId, name: displayName, icon })),
    availableExtensions: inventory.marketplace
      .filter(
        ({ extensionId, installName, installed: onDevice, extensionPack }) =>
          !onDevice &&
          !extensionPack?.length &&
          !isHarness(extensionId) &&
          (extensionId
            ? !installed.has(extensionId) && !toAdd.has(extensionId)
            : !installedNames.has(installName) && !toAdd.has(`pstdio.${installName}`)),
      )
      .map(({ installName, displayName, icon }) => ({ key: installName, name: displayName, icon })),
  };
};
