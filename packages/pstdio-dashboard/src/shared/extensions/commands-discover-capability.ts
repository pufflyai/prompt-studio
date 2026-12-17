import type { PstdioClient } from "@pstdio/sdk/client";
import type { WebviewHostCapabilityParams, WebviewHostCapabilityResults } from "pstdio-api-contracts/extension-kernel";
import { getApiClient } from "@/lib/api";
import { resolveLocalizableString } from "./extension-localization";

/**
 * Host side of the webview `commands.discover` capability. The bridge gate has already
 * checked the contract grant; the API reads the project snapshot that runs the commands.
 */
export const createCommandsDiscoverCapability =
  (projectId: string, client: Pick<PstdioClient, "extensions"> = getApiClient()) =>
  async ({
    contractId,
  }: WebviewHostCapabilityParams["commands.discover"]): Promise<WebviewHostCapabilityResults["commands.discover"]> => {
    const { commands } = await client.extensions.listCommands(projectId, { implements: contractId });
    return commands
      .map((command) => {
        const id = command.localId ?? command.id.slice(`${command.extensionId}.command.`.length);
        const description =
          command.description === undefined
            ? undefined
            : resolveLocalizableString(command.description, command.extensionId, undefined, undefined, projectId);
        return {
          commandId: command.id,
          command: { extensionId: command.extensionId, kind: "command" as const, id },
          extensionId: command.extensionId,
          extensionName: command.extensionName ?? command.extensionId,
          title: resolveLocalizableString(command.title, command.extensionId, undefined, undefined, projectId),
          ...(description === undefined ? {} : { description }),
        };
      })
      .sort((a, b) => a.extensionId.localeCompare(b.extensionId) || a.command.id.localeCompare(b.command.id));
  };
