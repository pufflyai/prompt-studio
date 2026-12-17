import type { LocalizableString } from "@pstdio/sdk/api";
import type { PstdioClient } from "@pstdio/sdk/client";
import type { WebviewHostCapabilityParams, WebviewHostCapabilityResults } from "pstdio-api-contracts/extension-kernel";
import i18n from "@/i18n";
import { getApiClient } from "@/lib/api";

/**
 * Host side of the webview `commands.discover` capability. The bridge gate has already
 * checked the contract grant; the API reads the project snapshot that runs the commands.
 */
export const createCommandsDiscoverCapability = (
  projectId: string,
  client: Pick<PstdioClient["extensions"], "listCommands"> = getApiClient().extensions,
) => {
  return async ({
    contractId,
  }: WebviewHostCapabilityParams["commands.discover"]): Promise<WebviewHostCapabilityResults["commands.discover"]> => {
    const { commands, translations } = await client.listCommands(projectId, { implements: contractId });
    // Appearance and command metadata refresh independently. Use the same
    // snapshot for labels and providers, even on the first frame after reload.
    const bundles = new Map(translations?.map((record) => [record.extensionId, record]));
    const resolve = (label: LocalizableString, id: string) => {
      if (typeof label === "string") return label;
      const record = bundles.get(id);
      if (record)
        for (const locale of [...i18n.languages, record.defaultLocale]) {
          const value = record.bundles[locale]?.[label.$l10n];
          if (typeof value === "string") return value;
        }
      return label.default ?? label.$l10n;
    };
    return commands
      .map((command) => {
        const id = command.localId ?? command.id.slice(`${command.extensionId}.command.`.length);
        const description =
          command.description === undefined ? undefined : resolve(command.description, command.extensionId);
        return {
          commandId: command.id,
          command: { extensionId: command.extensionId, kind: "command" as const, id },
          extensionId: command.extensionId,
          extensionName: command.extensionName ?? command.extensionId,
          title: resolve(command.title, command.extensionId),
          ...(description === undefined ? {} : { description }),
        };
      })
      .sort((a, b) => a.extensionId.localeCompare(b.extensionId) || a.command.id.localeCompare(b.command.id));
  };
};
