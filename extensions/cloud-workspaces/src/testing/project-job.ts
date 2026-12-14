import { realpath } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionProcessApi } from "@pstdio/sdk/extensions";
import type { BranchKind, TemplateRef } from "./branch-templates";
import type { RunnerBinding } from "./cloud-runner";
import type { Api } from "./connection";
import { claimEnvironment, readManagedEnvironment, stopEnvironment } from "./environments";
import { notifyRunChange } from "./events";
import { persistResult } from "./result-persistence";
import { runDeadline, runTimeoutSeconds } from "./run-deadline";
import { collectLog, timeoutSummary } from "./run-result";
import type { RunCollectionDeps, RunDeps, RunRecord, RunSummary } from "./runs";
import { activateEnvironment } from "./setup-claims";
import { withSourceArchive } from "./source";
import type { RunStorage } from "./storage";
import { createTrackedEnvironment } from "./workspace-creation";

export type JobTemplate = TemplateRef & { kind: BranchKind };

export async function projectJob(
  process: ExtensionProcessApi,
  root: string,
  ref: string | undefined,
  kind: BranchKind,
  templates: JobTemplate[],
) {
  const path = ".pstdio/cloud.json";
  if (!ref && (await realpath(join(root, path))) !== join(await realpath(root), path))
    throw new Error(`Use a regular file for ${path}`);
  const content = ref
    ? (
        await process.runOrThrow({
          command: ["git", "-C", root, "show", "--no-ext-diff", "--end-of-options", `${ref}:${path}`],
        })
      ).stdout
    : await Bun.file(join(root, path)).text();
  const profile = JSON.parse(content)[kind];
  if (!profile || typeof profile.command !== "string" || !profile.command.trim() || profile.command.length > 4096)
    throw new Error(`Define a ${kind} command in ${path}.`);
  const approved = templates.find((t) => t.kind === kind && t.name === profile.name);
  if (!approved)
    throw new Error(
      `Cloud has no approved ${kind} template named ${profile.name}. Check the deployment’s workspace_jobs configuration.`,
    );
  return { command: profile.command as string, template: { name: approved.name, version: approved.version } };
}

export function jobStorage(api: Api, request = fetch): RunStorage {
  const url = async (object: string, signal?: AbortSignal) => {
    const match = /^(sources|logs|results)\/([a-f0-9-]{36})\.(tar\.gz|log|json)$/.exec(object);
    if (!match) throw new Error("Invalid workspace transfer.");
    const { url } = await api<{ url: string }>({
      method: "POST",
      path: "/v1/workspaces/transfers",
      body: { runId: match[2]!, object: match[1]!.slice(0, -1) },
      signal,
    });
    const target = new URL(url);
    if (target.protocol !== "https:" || target.username || target.password)
      throw new Error("Invalid workspace transfer origin.");
    return target.href;
  };
  return {
    async upload(object, archive) {
      const response = await request(await url(object), { method: "PUT", body: archive, redirect: "error" });
      await response.body?.cancel();
      if (!response.ok) throw new Error(`Source upload returned HTTP ${response.status}.`);
    },
    async download(object, options) {
      const signal = options?.signal;
      const response = await request(await url(object, signal), { redirect: "error", signal });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (!response.ok) throw new Error(`Workspace download returned HTTP ${response.status}.`);
      return new Uint8Array(await response.arrayBuffer());
    },
    async signedUrl() {
      throw new Error("Workspace launch inputs are issued by Cloud.");
    },
  };
}

export async function startProjectJob(
  deps: RunDeps,
  binding: RunnerBinding,
  input: {
    root: string;
    kind?: BranchKind;
    command?: string;
    ref?: string;
    base?: string;
    timeoutMinutes?: number;
    keepEnvironment?: boolean;
    environmentId?: string;
    sessionId?: string;
  },
  signal?: AbortSignal,
) {
  const timeoutSeconds = runTimeoutSeconds(input.timeoutMinutes ?? deps.settings.timeoutMinutes, true);
  if (input.keepEnvironment || input.environmentId)
    throw new Error("Cloud jobs use a fresh, disposable workspace for each run.");
  const runId = crypto.randomUUID();
  const kind = input.kind ?? "tests";
  return withSourceArchive(
    deps.process,
    input.root,
    input.ref,
    async (source) => {
      const { template, command: defaultCommand } = await projectJob(
        deps.process,
        input.root,
        input.ref ? source.revision : undefined,
        kind,
        binding.templates,
      );
      const command = input.command?.trim() || defaultCommand;
      if (command.length > 4096) throw new Error("Command exceeds 4096 characters.");
      signal?.throwIfAborted();
      await deps.storage.upload(`sources/${runId}.tar.gz`, source.archive);
      const startedAt = new Date().toISOString();
      const environment = await createTrackedEnvironment(
        deps,
        { ...deps.settings, templateName: template.name, templateVersion: template.version },
        {
          runId,
          purpose: kind === "tests" ? "remote-testing" : "pstdio-preview",
          job: { command, timeoutSeconds, revision: source.revision, sha256: source.sha256 },
          async adopt(environment) {
            if (
              !(await claimEnvironment(deps.store, environment.id, runId, { until: Date.now() + 120000, stop: true }))
            )
              throw new Error("Workspace already claimed.");
            const record: RunRecord = {
              projectId: deps.projectId,
              runId,
              environmentId: environment.id,
              requestId: runId,
              conversationId: runId,
              command,
              root: input.root,
              startedAt,
              timeoutSeconds,
              stopAfterRun: true,
              template,
              ...(input.sessionId ? { sessionId: input.sessionId } : {}),
            };
            await deps.store.set(`run:${runId}`, record);
            await activateEnvironment(deps.store, environment.id, runId);
          },
        },
        signal,
      );
      const record = await deps.store.get<RunRecord>(`run:${runId}`);
      if (!record || record.environmentId !== environment.id) throw new Error("Missing Cloud run record.");
      await notifyRunChange(deps);
      return { record, files: source.files, bytes: source.archive.size };
    },
    input.base,
  );
}

export async function collectProjectJob(deps: RunCollectionDeps, record: RunRecord, signal?: AbortSignal) {
  const workspace = await readManagedEnvironment(deps.api, record.environmentId, record.projectId!, signal);
  if (workspace.external_id !== `${workspace.metadata.purpose}-${record.runId}`)
    throw new Error("Workspace does not match the saved run.");
  const { error: _, ...base } = timeoutSummary(record);
  const save = (summary: RunSummary) => persistResult(deps, record, summary, true, signal);
  if (workspace.state === "canceled") return save({ ...base, status: "canceled" });
  if (workspace.state === "expired") return save(timeoutSummary(record));
  if (!["succeeded", "failed", "preserved"].includes(workspace.state)) {
    if (Date.now() < runDeadline(record)) return null;
    await stopEnvironment(deps.api, record.environmentId, signal);
    return save(timeoutSummary(record));
  }
  const result = await deps.storage.download(`results/${record.runId}.json`, { signal });
  if (!result)
    return save({ ...base, status: "error", error: workspace.reason_code || "Workspace ended without a result." });
  const receipt = JSON.parse(new TextDecoder().decode(result));
  if (
    (receipt?.error !== undefined && typeof receipt.error !== "string") ||
    receipt?.runId !== record.runId ||
    !Number.isFinite(receipt.durationMs) ||
    typeof receipt.timedOut !== "boolean" ||
    !(Number.isInteger(receipt.exitCode) || receipt.exitCode === null)
  )
    throw new Error("Invalid workspace result.");
  const log = await collectLog(deps, record.runId, signal);
  let status: RunSummary["status"] = "failed";
  if (receipt.error || !log.logPath) status = "error";
  else if (receipt.timedOut) status = "timed_out";
  else if (receipt.exitCode === 0 && workspace.state === "succeeded") status = "passed";
  return save({
    ...base,
    ...log,
    status,
    exitCode: receipt.exitCode,
    durationMs: receipt.durationMs,
    ...(status === "error" ? { error: receipt.error || "Missing log." } : {}),
  });
}
