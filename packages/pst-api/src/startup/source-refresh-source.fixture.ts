import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionApiMode } from "pst-api-contracts/extension-host";
import { createTestExtensionSource } from "../features/extensions/test-utils/create-test-extension-source";

export const prepareSourceRefreshFixture = (root: string, extensionApiMode: ExtensionApiMode) => {
  const source = createTestExtensionSource({
    root,
    extensionApiMode,
    name: "startup-fixture",
    installName: "startup-fixture",
    displayName: "Startup fixture",
  });
  writeFileSync(
    join(source, "extension.ts"),
    `export default {commands:[{id:"ready",ref:{kind:"command",id:"ready"},title:"Ready",run:()=>"ready"}]};`,
  );
  writeFileSync(join(source, "README.md"), "Startup source fixture\n");
  return source;
};
