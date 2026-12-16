import type { CommandInvocation } from "@pstdio/sdk/extensions";
import {
  kanbanLaneDetailsSchema,
  kanbanLaneDisclosureSchema,
  kanbanLanePageMatchesQuery,
  kanbanLanePageSchema,
  kanbanLaneQuerySchema,
} from "pstdio-api-contracts";
import type { ExtensionRuntime, RuntimeCommandRecord } from "../../types/runtime";
import { validateCommandParams } from "./validate-params";

const allowsBoardLaneInvocation = (
  runtime: ExtensionRuntime,
  commandId: string,
  projectId: string,
  invocation: CommandInvocation,
) => {
  if (!runtime.boardLaneCommands?.has(commandId)) return true;
  const { params, resource } = invocation;
  if (
    !("viewId" in params) ||
    !("projectId" in params) ||
    params.projectId !== projectId ||
    (resource?.projectId && resource.projectId !== projectId)
  )
    return false;
  const lane = runtime.boardLanes?.find(
    (item) =>
      item.viewId === params.viewId && (item.queryHandlerId === commandId || item.disclosureHandlerId === commandId),
  );
  if (!lane) return false;
  return (lane.queryHandlerId === commandId ? kanbanLaneQuerySchema : kanbanLaneDisclosureSchema).safeParse(params)
    .success;
};

// A handler may edit its own input. Keep the approved bounds for validating its result.
export const approvedLaneParams = (runtime: ExtensionRuntime, id: string, params: CommandInvocation["params"]) =>
  runtime.boardLaneCommands?.has(id) ? structuredClone(params) : params;

export const boardLaneResult = (
  runtime: ExtensionRuntime,
  id: string,
  params: CommandInvocation["params"],
  value: unknown,
) => {
  if (!runtime.boardLaneCommands?.has(id)) return value;
  const viewId = "viewId" in params ? params.viewId : undefined;
  const lane = runtime.boardLanes?.find((item) => item.viewId === viewId && item.queryHandlerId === id);
  if (!lane) return kanbanLaneDetailsSchema.parse(value);
  const query = kanbanLaneQuerySchema.parse(params);
  const page = kanbanLanePageSchema.parse(value);
  if (!kanbanLanePageMatchesQuery(page, query)) throw new Error("Lane returned rows outside the requested page");
  return page;
};

export const validateExtensionInvocation = (
  runtime: ExtensionRuntime,
  record: RuntimeCommandRecord,
  projectId: string,
  invocation: CommandInvocation,
) =>
  allowsBoardLaneInvocation(runtime, record.id, projectId, invocation)
    ? validateCommandParams(record.params, invocation.params)
    : { ok: false as const, reason: "Board lane is unavailable in this project or view." };
