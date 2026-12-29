import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts";
import { freshInstallArgs } from "./fresh-install";

export const verifyProviderPackageConsumer = (root: string, sdkArchive: string, repoRoot: string) => {
  const run = (cwd: string, args: string[]) => {
    const result = Bun.spawnSync(["bun", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    if (result.exitCode !== 0)
      throw new Error(`Provider package check: ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  };
  const provider = join(root, "provider");
  const consumer = join(root, "provider-consumer");
  mkdirSync(provider);
  mkdirSync(consumer);
  writeFileSync(
    join(provider, "package.json"),
    JSON.stringify({
      name: "review-provider",
      publisher: "verify",
      version: "1.0.0",
      type: "module",
      main: "./extension.ts",
      exports: { ".": "./extension.ts", "./contracts": "./contracts.ts" },
      files: ["*.ts"],
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      dependencies: { "@pstdio/sdk": `file:${sdkArchive}` },
    }),
  );
  writeFileSync(
    join(provider, "extension.ts"),
    `import { defineCommand, defineExtension, definePage, definePlacement, defineView, defineWorkspaceType, packageAsset, params, workbenchModes, type WorkspaceProviderDirectory, type WorkspaceProviderResult } from "@pstdio/sdk/extensions";
export const save = defineCommand({ id: "save", title: "Save", params: { text: params.text({ required: true }) }, run: async (_ctx, input) => ({ text: input.text }) });
const view = defineView({ id: "content", title: "Content", body: { kind: "webview", entry: packageAsset("./view.ts", import.meta.url) } });
export const page = definePage({ id: "notes", title: "Notes", path: "notes", mode: workbenchModes.project, view: view.ref });
export const inspectorPanel = definePlacement({ id: "inspector", mode: workbenchModes.project, region: "side", item: { kind: "view", view: view.ref, presence: "closed" } });
export const form = definePage({ id: "edit", title: "Edit note", path: "edit", mode: workbenchModes.project, view: view.ref });
const localResult = (directory: WorkspaceProviderDirectory): WorkspaceProviderResult => ({
  state: "ready", executionKind: "local", executionTarget: { kind: "local", rootPath: directory.path },
  providerRef: { version: 1, data: { directory: directory.path } },
  capabilities: { files: "write", diff: false, merge: false, rebase: false, delete: true },
});
export const local = defineWorkspaceType({
  id: "local", label: "Local environment",
  async discover(ctx) {
    return (await ctx.workspaces.getDefault()) ? { params: { revision: params.text({ defaultValue: "main" }) } } : null;
  },
  async validateParams(ctx, input) {
    if (!await ctx.workspaces.getDefault() || typeof input.revision !== "string") throw new Error("Choose a revision");
  },
  async create(ctx, input) {
    if (!ctx.localDirectory) throw new Error("Host does not provide local workspace directories");
    const directory = await ctx.localDirectory();
    await directory.files.writeText("identity.txt", input.workspaceId);
    await ctx.process.runOrThrow({ command: ["bun", "--version"], cwd: directory.path });
    return localResult(directory);
  },
  async resolve(ctx) { return localResult(await ctx.localDirectory!()); },
  async delete(ctx) { await (await ctx.localDirectory!()).remove(); },
});
export default defineExtension({ commands: [save], views: [view], pages: [page, form], placements: [inspectorPanel], workspaceTypes: [local] });\n`,
  );
  writeFileSync(
    join(provider, "contracts.ts"),
    `import { qualifyRef } from "@pstdio/sdk/extensions";
import { form, inspectorPanel, page, save } from "./extension";
export const notes = qualifyRef("verify.review-provider", page.ref);
export const editNote = qualifyRef("verify.review-provider", form.ref);
export const inspector = qualifyRef("verify.review-provider", inspectorPanel.ref);
export const saveNote = qualifyRef("verify.review-provider", save.ref);\n`,
  );
  run(provider, freshInstallArgs(repoRoot, provider, "provider"));
  const archive = join(root, "provider.tgz");
  run(provider, ["pm", "pack", "--filename", archive]);
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      dependencies: { "review-provider": `file:${archive}`, "@pstdio/sdk": `file:${sdkArchive}`, typescript: "6.0.2" },
    }),
  );
  writeFileSync(
    join(consumer, "consumer.ts"),
    `import { notes, editNote, inspector, saveNote } from "review-provider/contracts";
import { defineExtension, defineNavigationItem, defineView, packageAsset, workbenchModes, type CommandRef, type NavigationTarget } from "@pstdio/sdk/extensions";
const terminal = defineView({ id: "shell", title: "Shell", body: { kind: "webview", entry: packageAsset("./view.ts", import.meta.url) } });
const modal: NavigationTarget = { kind: "dialog", page: editNote };
if (modal.page.extensionId !== "verify.review-provider") throw new Error("Dialog lost provider ownership");
export const saved: CommandRef<{ text: string }, { text: string }> = saveNote;
// @ts-expect-error Qualification must preserve command result types.
export const wrong: CommandRef<{ text: string }, { revision: number }> = saveNote;
export default defineExtension({ views: [terminal], navigationItems: [defineNavigationItem({ id: "open", label: "Open provider", owner: workbenchModes.project, action: { kind: "compound", targets: [{ kind: "page", page: notes }, { kind: "panel", panel: inspector }] } })] });
if (notes.extensionId !== "verify.review-provider" || inspector.extensionId !== notes.extensionId || saveNote.extensionId !== notes.extensionId) throw new Error("Consumer lost provider ownership");\n`,
  );
  writeFileSync(
    join(consumer, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        types: [],
        lib: ["ES2022", "DOM"],
      },
      include: ["consumer.ts"],
    }),
  );
  run(consumer, freshInstallArgs(repoRoot, consumer, "provider-consumer"));
  run(consumer, ["node_modules/typescript/bin/tsc", "--noEmit"]);
  run(consumer, ["check"]);
  run(consumer, ["consumer.ts"]);
  console.log(
    "Verified provider pages, typed command refs and local workspace discovery/directory contracts through separately installed packages.",
  );
};
