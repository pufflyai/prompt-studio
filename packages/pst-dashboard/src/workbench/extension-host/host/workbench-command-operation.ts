import type { ExtensionCommandRecord } from "@pstdio/sdk/api";
import { CommandOutcomeError, type ResourceRef } from "@pstdio/sdk/extensions";
import { defaultPageResourceCodec } from "pstdio-api-contracts/extension-kernel";
import { text } from "pstdio-extensions/workbench";
import { z } from "zod";
import { classifyApiWrite } from "../../model/registries/mutations/operation-failures";
import { operationSubject, type WorkbenchOperations } from "../../model/registries/mutations/operations";

export const extensionCommandOperation = "extension.command";
const artifactPublication = "pstdio.artifacts.command.publish";
const plannerStartWork = "pstdio.planner.command.start-work";
const legacyPlannerAttempt = "pstdio.planner.command.run-attempt";
const plannerReview = "pstdio.planner.command.review";
const startWorkDraftSchema = z.object({
  ticket: z.string().optional(),
  rowId: z.string().optional(),
  workspaceId: z.string().optional(),
  agent: z.object({ harnessId: z.string(), model: z.string().optional() }).optional(),
  workspace: z
    .object({ providerId: z.string(), params: z.object({ base: z.string().optional() }).optional() })
    .transform(({ providerId, params }) =>
      providerId === "pstdio.worktree" && params?.base ? { providerId, params: { base: params.base } } : { providerId },
    )
    .optional(),
});
const reviewDraftSchema = z.object({
  requestId: z.string(),
  response: z.union([
    z.object({ confirmed: z.literal(true) }),
    z.object({ answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])) }),
  ]),
});
const plannerDraftSchemas = new Map<string, z.ZodType<Record<string, unknown>>>([
  [plannerStartWork, startWorkDraftSchema],
  [legacyPlannerAttempt, startWorkDraftSchema.extend({ newVariant: z.boolean().optional() })],
  [plannerReview, reviewDraftSchema],
]);
const isPlannerStartWork = (command: ExtensionCommandRecord) =>
  command.id === plannerStartWork && command.extensionId === "pstdio.planner";
const isLegacyPlannerAttempt = (command: ExtensionCommandRecord) =>
  command.id === legacyPlannerAttempt && command.extensionId === "pstdio.planner";

const retainedCommandDraft = (command: ExtensionCommandRecord, projectId: string, params?: Record<string, unknown>) => {
  const draft: Record<string, unknown> = { commandId: command.id };
  if (command.extensionId === "pstdio.planner") {
    const result = plannerDraftSchemas.get(command.id)?.safeParse(params);
    if (result?.success) return { ...draft, ...result.data };
  }
  if (command.id !== artifactPublication || command.extensionId !== "pstdio.artifacts") return draft;
  for (const key of ["file_path", "favicon", "label"]) {
    const value = params?.[key];
    if (typeof value === "string") draft[key] = value;
  }
  const url = params?.url;
  const path = `/projects/${encodeURIComponent(projectId)}/extensions/pstdio.artifacts/artifacts/view`;
  if (typeof url === "string" && url.startsWith(`${path}?`)) {
    const location = new URL(url, "http://localhost");
    const uri = location.searchParams.get("resource");
    const resource = uri && defaultPageResourceCodec.fromUri(uri);
    if (
      resource &&
      resource.type === "artifact" &&
      resource.extensionId === command.extensionId &&
      resource.projectId === projectId &&
      location.pathname === path
    ) {
      const search = new URLSearchParams({ resource: defaultPageResourceCodec.toUri(resource) });
      draft.url = `${path}?${search}`;
    }
  }
  return draft;
};

export const runWorkbenchCommandOperation = <T>(input: {
  operations: WorkbenchOperations;
  projectId: string;
  command: ExtensionCommandRecord;
  source?: ResourceRef;
  params?: Record<string, unknown>;
  onAdmitted?(): void;
  write(signal: AbortSignal): Promise<T>;
}) => {
  const { operations, projectId, command, source } = input;
  // The declaration does not promise a record identity. Match every invocation of the command in this project.
  const requestId =
    command.extensionId === "pstdio.planner" &&
    command.id === plannerReview &&
    typeof input.params?.requestId === "string"
      ? input.params.requestId
      : undefined;
  const plannerStart = isPlannerStartWork(command);
  const start = plannerStart ? startWorkDraftSchema.safeParse(input.params).data : undefined;
  const startTicket = source?.type === "ticket" ? source.id : (start?.rowId ?? start?.ticket);
  const identity = requestId ?? (plannerStart ? startTicket : undefined);
  const subjects = identity ? [command.id, identity] : [command.id];
  const subject = operationSubject(extensionCommandOperation, projectId, ...subjects);
  const { pending, recovery } = operations.getSnapshot();
  const matches = (entry: { subjects: readonly string[] }) => entry.subjects.includes(subject);
  if (pending.some(matches) || recovery.some((entry) => entry.status !== "rejected" && matches(entry)))
    throw new Error("This action is still pending. See System activity for recovery.");
  const result = operations.submit({
    domain: extensionCommandOperation,
    projectId,
    subjects: [subject],
    title: text(command.title, "Run extension action"),
    source,
    draft: retainedCommandDraft(command, projectId, input.params),
    describeRecovery: () => "Prompt Studio couldn’t confirm whether the action went through.",
    releaseOnDiscard: true,
    showPending: true,
    classify: (error) => {
      if (error instanceof CommandOutcomeError && error.outcome.status === "error") {
        const name = error.outcome.error?.name;
        if (isLegacyPlannerAttempt(command) && name === "AttemptLaunchRefused") return "rejected";
      }
      return classifyApiWrite(error);
    },
    write: input.write,
  }).result;
  if (
    plannerStart ||
    isLegacyPlannerAttempt(command) ||
    (command.id === artifactPublication &&
      command.extensionId === "pstdio.artifacts" &&
      typeof input.params?.file_path === "string" &&
      input.params.file_path.trim())
  )
    input.onAdmitted?.();
  return result;
};
