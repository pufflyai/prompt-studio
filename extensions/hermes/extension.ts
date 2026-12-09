import { defineExtension } from "@pstdio/sdk/extensions";
import { gateway } from "./src/gateway";
import { harness } from "./src/harness";
import { setupContributions } from "./src/setup";

export default defineExtension({
  connections: [gateway],
  harnesses: [harness],
  ...setupContributions,
});
