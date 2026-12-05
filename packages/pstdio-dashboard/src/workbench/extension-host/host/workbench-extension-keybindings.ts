import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { NavigationTarget as ExtensionNavigationTarget } from "@pstdio/sdk/extensions";
import { commandRefId } from "@pstdio/sdk/extensions";
import type { ExtensionKeybindingRecord } from "pstdio-api-contracts";
import type { WorkbenchModuleContext } from "../../model";
import { toWorkbenchNavigationTarget } from "./extension-navigation-target";

type KeybindingPlatform = keyof NonNullable<ExtensionKeybindingRecord["platformOverrides"]>;

const currentPlatform = (): KeybindingPlatform | undefined => {
  if (typeof navigator === "undefined") return undefined;
  const platform = `${navigator.platform} ${navigator.userAgent}`.toLowerCase();
  if (platform.includes("mac")) return "mac";
  if (platform.includes("win")) return "win";
  if (platform.includes("linux")) return "linux";
  return undefined;
};

export const resolveExtensionKeybindingChord = (binding: ExtensionKeybindingRecord, platform = currentPlatform()) =>
  (platform ? binding.platformOverrides?.[platform] : undefined) ?? binding.key;

export const registerWorkbenchExtensionKeybindings = (input: {
  bindings: ExtensionKeybindingRecord[];
  extensions?: WorkbenchExtensionMetadata["extensions"];
  createWhenExpression?: (when: ExtensionKeybindingRecord["when"]) => string | undefined;
  workbench: WorkbenchModuleContext;
}) =>
  input.bindings.map((binding) =>
    input.workbench.keybindings.registerKeybinding({
      id: binding.id,
      layer: binding.layer,
      targetScope: binding.targetScope,
      sticky: binding.sticky,
      sourceExtensionId: binding.extensionId,
      sourceExtensionLabel:
        input.extensions?.find((extension) => extension.id === binding.extensionId)?.displayName ||
        input.extensions?.find((extension) => extension.id === binding.extensionId)?.name,
      allowInInputs: binding.allowInInputs,
      action: toWorkbenchNavigationTarget(binding.action as ExtensionNavigationTarget, {
        commandIdOf: (command) =>
          command.extensionId ? commandRefId({ extensionId: command.extensionId, id: command.id }) : undefined,
      }),
      keybinding: resolveExtensionKeybindingChord(binding),
      when: input.createWhenExpression?.(binding.when),
    }),
  );
