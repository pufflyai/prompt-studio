import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "../resources";
import type { BranchKind } from "./branch-templates";

export const jobFile = ".pstdio/cloud.json";
export type JobLimits = { maxCpu: number; maxMemoryGiB: number; maxDiskGiB: number };
export type JobShape = { name: string; cpu: string; memory: string; diskGiB: number; port?: number };
type Definition = JobShape & { command: string };

export function missingJob(kind: BranchKind) {
  return new Error(
    kind === "preview"
      ? `Define a preview in ${jobFile}. Ask an agent to use create-cloud-preview-template or run templates job-save.`
      : `Define a ${kind} template in ${jobFile} or use templates job-save.`,
  );
}

function checkPort(kind: BranchKind, port: unknown) {
  if (kind === "tests" && port === undefined) return {};
  if (
    kind === "preview" &&
    typeof port === "number" &&
    Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    ![3284, 5900, 5901, 6080, 9222, 9229].includes(port)
  )
    return { port };
  throw new Error("Specify a non-reserved port from 1024 to 65535 for previews only.");
}

export function parseJob(kind: BranchKind, entry: unknown, limits?: JobLimits): Definition {
  if (!entry || typeof entry !== "object") throw missingJob(kind);
  if (Object.keys(entry).some((key) => !["name", "command", "cpu", "memory", "diskGiB", "port"].includes(key)))
    throw new Error(`Unsupported template field in ${jobFile}`);
  const { name, command, cpu, memory, diskGiB, port } = entry as Definition;
  if (typeof name !== "string" || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name))
    throw new Error("Use a template name with lowercase letters, digits and internal hyphens.");
  if (typeof command !== "string" || !command.trim() || command.length > 4096)
    throw new Error("Define a command of up to 4096 characters.");
  if (
    typeof cpu !== "string" ||
    !/^(?:[1-9]\d{0,6}m|(?:0|[1-9]\d{0,3})(?:\.\d{1,3})?)$/.test(cpu) ||
    parseFloat(cpu) <= 0
  )
    throw new Error("Use a CPU quantity such as 1 or 500m.");
  if (
    typeof memory !== "string" ||
    !/^[1-9]\d{0,7}(Mi|Gi)$/.test(memory) ||
    !Number.isSafeInteger(diskGiB) ||
    diskGiB < 1
  )
    throw new Error("Specify memory in Mi or Gi and disk space in whole GiB.");
  const cores = cpu.endsWith("m") ? parseFloat(cpu) / 1000 : Number(cpu);
  const gib = memory.endsWith("Mi") ? parseInt(memory, 10) / 1024 : parseInt(memory, 10);
  if (limits && (cores > limits.maxCpu || gib > limits.maxMemoryGiB || diskGiB > limits.maxDiskGiB))
    throw new Error("Template exceeds Cloud workspace limits. Check Cloud Control status.");
  return { name, command: command.trim(), cpu, memory, diskGiB, ...checkPort(kind, port) };
}
const kindParam = params.select({
  label: l10n("remote-testing.template-type", "Template type"),
  required: true,
  options: [
    { value: "tests", label: "Run tests", localizedLabel: l10n("remote-testing.run-tests", "Run tests") },
    {
      value: "preview",
      label: "Run project preview",
      localizedLabel: l10n("remote-testing.run-project-preview", "Run project preview"),
    },
  ],
});
function selectKind(kind: string): BranchKind {
  if (kind === "tests" || kind === "preview") return kind;
  throw new Error("Choose tests or preview.");
}
export async function projectFile(ctx: ExtensionContextBase) {
  const files = ctx.workspaceFiles ?? ctx.projectFiles;
  if (!files) throw new Error("Open a workspace with file access.");
  const content = (await files.exists(jobFile)) ? JSON.parse(await files.readText(jobFile)) : {};
  if (!content || typeof content !== "object" || Array.isArray(content))
    throw new Error("Invalid project template file.");
  return {
    entries: content as Record<string, unknown>,
    save: () => files.writeText(jobFile, `${JSON.stringify(content, null, 2)}\n`),
  };
}

export const listJobTemplates = defineCommand({
  id: "templates.job-list",
  title: l10n("cloud-workspaces.job-list", "List project job templates"),
  cli: true,
  async run(ctx) {
    return (await projectFile(ctx)).entries;
  },
});
export const saveJobTemplate = defineCommand({
  id: "templates.job-save",
  title: l10n("cloud-workspaces.job-save", "Save project job template"),
  cli: true,
  mutating: true,
  params: {
    kind: kindParam,
    name: params.text({ label: l10n("cloud-workspaces.job-name", "Template name"), required: true }),
    command: params.longText({ label: l10n("cloud-workspaces.job-command", "Shell command"), required: true }),
    cpu: params.text({ label: l10n("cloud-workspaces.job-cpu", "CPU cores"), required: true }),
    memory: params.text({ label: l10n("cloud-workspaces.job-memory", "Memory (Mi or Gi)"), required: true }),
    disk: params.number({ label: l10n("cloud-workspaces.job-disk", "Disk space (GiB)"), required: true }),
    port: params.number({ label: l10n("cloud-workspaces.job-port", "Preview port") }),
  },
  async run(ctx, input) {
    const kind = selectKind(input.kind);
    const { name, command, cpu, memory, disk, port } = input;
    const template = parseJob(kind, { name, command, cpu, memory, diskGiB: disk, port });
    const file = await projectFile(ctx);
    file.entries[kind] = template;
    await file.save();
    await ctx.events.emit(changed, {});
    return { path: jobFile, kind, name: template.name };
  },
});
export const removeJobTemplate = defineCommand({
  id: "templates.job-remove",
  title: l10n("cloud-workspaces.job-remove", "Remove project job template"),
  cli: true,
  mutating: true,
  params: { kind: kindParam },
  async run(ctx, input) {
    const kind = selectKind(input.kind);
    const file = await projectFile(ctx);
    if (!(kind in file.entries)) throw new Error(`No saved template for ${kind}.`);
    delete file.entries[kind];
    await file.save();
    await ctx.events.emit(changed, {});
    return { path: jobFile, kind };
  },
});
