import { expect, test } from "bun:test";
import {
  defineCommand,
  defineExtension,
  defineResourceKind,
  extendResourceKind,
  workbenchResourceKinds,
} from "@pstdio/sdk/extensions";
import { workbenchExtensionMetadataSchema } from "pst-api-contracts";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { createWorkbenchExtensionMetadata } from "../../workbench/metadata/workbench-extension-metadata";
import type { LoadedExtensionSource } from "../loader";
import { normalizeExtensionSources } from "./index";

const normalize = (definition: LoadedExtensionSource["definition"]) =>
  normalizeExtensionSources([
    {
      packagePath: "/fake/notes",
      sourcePath: "/fake/notes/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "test.notes",
        name: "notes",
        publisher: "test",
        version: "1.0.0",
        main: "./extension.ts",
        enginesPstdio: `^${EXTENSION_API_VERSION}`,
      },
      definition,
    },
  ]);
const archive = defineCommand({ id: "archive", title: "Archive", run() {} });

test("actions on own resources and on sessions reach the workbench", () => {
  const note = defineResourceKind({
    id: "note",
    actions: [{ command: archive.ref, icon: "Archive", when: { metadata: { archived: false } } }],
  });
  const session = extendResourceKind({
    kind: workbenchResourceKinds.session,
    actions: [{ command: archive.ref, label: "Archive session" }],
  });
  const runtime = normalize(defineExtension({ commands: [archive], resourceKinds: [note, session] }));
  expect(runtime.diagnostics).toEqual([]);
  const metadata = workbenchExtensionMetadataSchema.parse(createWorkbenchExtensionMetadata({ runtime }));
  const command = { kind: "command", id: "archive", extensionId: "test.notes" };
  expect(metadata.resourceKinds.map(({ localId }) => localId)).toEqual(["note"]);
  expect(metadata.resourceActions).toMatchObject([
    { command, icon: "Archive", resource: { extensionId: "test.notes", id: "note" } },
    { command, label: "Archive session", resource: { extensionId: "pstdio", id: "session" } },
  ]);
});

test("an action is dropped with a reason when its command or resource kind belongs to someone else", () => {
  const resource = workbenchResourceKinds.workspace;
  const runtime = normalize({
    commands: [archive],
    resourceActions: [
      { command: archive.ref, resource },
      { command: { kind: "command", id: "missing" }, resource },
      { command: archive.ref, resource: { kind: "resource-kind", id: "ticket", extensionId: "test.planner" } },
      { command: archive.ref, resource, icon: 4 as unknown as string },
    ],
  });
  expect(runtime.resourceActions).toHaveLength(1);
  expect(runtime.diagnostics.map(({ code, metadata }) => [code, metadata?.field])).toEqual([
    ["invalid_resource_action", "resourceActions.1"],
    ["invalid_resource_action", "resourceActions.2"],
    ["invalid_resource_action", "resourceActions.3"],
  ]);
});
