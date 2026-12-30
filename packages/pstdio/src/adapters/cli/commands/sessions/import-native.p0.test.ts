import { expect, test } from "bun:test";
import yargs from "yargs";
import { builder, command, createHandler } from "./import-native";

test("import-native passes a literal native ID and the selected project and workspace", async () => {
  const requests: unknown[] = [];
  const handler = createHandler({
    importNative: async (input) => {
      requests.push(input);
      return { id: "local" };
    },
    log: () => {},
  });
  await yargs([])
    .command({ command, builder, handler })
    .strict()
    .parseAsync([
      "import-native",
      "--agent",
      "codex",
      "--agent-session-id",
      "000123",
      "--project-id",
      "project",
      "--workspace-id",
      "WS-1",
    ]);
  expect(requests).toEqual([{ agent: "codex", agentSessionId: "000123", projectId: "project", workspaceId: "WS-1" }]);
});
