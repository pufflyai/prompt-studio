import { expect, test } from "bun:test";
import { warnAboutBlockedFolders } from "./blocked-folder-warning";

test.each([
  { blocked: ["/Users/me/Documents/app"], warnings: 1 },
  { blocked: [], warnings: 0 },
])("names the folders a started runtime may not read ($warnings)", async ({ blocked, warnings }) => {
  using server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => Response.json({ blocked }) });
  const messages: string[] = [];
  await warnAboutBlockedFolders(
    {
      schemaVersion: 1,
      protocolVersion: 1,
      pid: 1234,
      instanceId: "runtime-one",
      ownerType: "persistent",
      origin: `http://127.0.0.1:${server.port!}`,
      token: "runtime-secret",
      appVersion: "0.54.0",
      startedAt: "2026-12-24T10:39:40.456Z",
    },
    "darwin",
    (message) => {
      messages.push(message);
    },
  );
  expect(messages).toHaveLength(warnings);
  for (const folder of blocked) expect(messages[0]).toContain(folder);
});
