import type { ExtensionCommandRecord } from "pstdio-api-contracts";
import type { RuntimeCommandRecord } from "pstdio-extensions";

export const toCommandRecord = (command: RuntimeCommandRecord, extensionName?: string): ExtensionCommandRecord => ({
  id: command.id,
  localId: command.localId,
  extensionId: command.extensionId,
  extensionName,
  title: command.title,
  description: command.description,
  implements: command.implements?.length ? [...command.implements] : undefined,
  cliPath: command.cli?.pathKey,
  cliAliases: command.cli?.deprecatedPaths?.map((alias) => alias.join(" ")),
  examples: command.cli?.examples,
  automation: command.automation,
  mutating: command.mutating,
  readOnly: command.readOnly,
  params: command.params as ExtensionCommandRecord["params"],
});
