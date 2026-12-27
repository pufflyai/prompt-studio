import type { RendererEventReference } from "@pstdio/sdk/extensions";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import { z } from "zod";
import { refreshEventIds } from "../../workbench/metadata/workbench-extension-metadata-normalizers";
import { createDiagnostic } from "../diagnostics";
import type { Accumulator } from "./accumulator";

const id = z.string().min(1);
const commandRef = z.object({ kind: z.literal("command"), id, extensionId: id.optional() });
const eventRef = z.custom<RendererEventReference>(
  (value) =>
    (typeof value === "string" && /^[^.]+\..+/.test(value)) ||
    z.object({ id, extensionId: id.optional() }).safeParse(value).success,
);
const boardLaneSchema = z.object({
  target: z.object({ kind: z.literal("view"), id, extensionId: id }),
  columnGrouping: id.optional(),
  query: commandRef,
  disclosure: commandRef.optional(),
  refreshEvents: z.array(eventRef).optional(),
});

const reject = (
  runtime: Accumulator,
  extensionId: string,
  message: string,
  severity: "warning" | "error" = "error",
) => {
  runtime.diagnostics.push(createDiagnostic({ extensionId, code: "invalid_board_lane", message, severity }));
  return [];
};

const resolveLaneHandler = (runtime: Accumulator, extensionId: string, ref: z.infer<typeof commandRef> | undefined) => {
  if (!ref || (ref.extensionId && canonicalExtensionId(ref.extensionId) !== extensionId)) return undefined;
  const command = runtime.commands.find((item) => item.extensionId === extensionId && item.localId === ref.id);
  if (
    !command?.readOnly ||
    command.confirmation ||
    command.requiresOwnerConfirmation ||
    command.resourceMutation ||
    command.copyResultToClipboard ||
    command.stream ||
    command.cli ||
    runtime.actionBindings[command.id]?.length ||
    command.palette.length ||
    command.automation ||
    command.mutating
  )
    return undefined;
  return command.id;
};

export const normalizeBoardLanes = (runtime: Accumulator, isolatedSource = false) => {
  const claims = runtime.extensions.flatMap(({ id: extensionId, definition }) => {
    const lanes = definition.boardLanes;
    if (lanes === undefined) return [];
    if (!Array.isArray(lanes)) return reject(runtime, extensionId, "boardLanes must be an array of lane declarations.");
    return lanes.flatMap((entry) => {
      const parsed = boardLaneSchema.safeParse(entry);
      if (!parsed.success)
        return reject(runtime, extensionId, "Board lane contains an invalid target, command or option.");
      const lane = parsed.data;
      return [{ extensionId, lane, targetOwner: canonicalExtensionId(lane.target.extensionId) }];
    });
  });
  if (!claims.length) return;
  const commands = new Set<string>();
  runtime.boardLaneCommands = commands;
  const eligible = claims.flatMap(({ extensionId, lane, targetOwner }) => {
    const queryHandlerId = resolveLaneHandler(runtime, extensionId, lane.query);
    const disclosureHandlerId = resolveLaneHandler(runtime, extensionId, lane.disclosure);
    if (!queryHandlerId || (lane.disclosure && (!disclosureHandlerId || disclosureHandlerId === queryHandlerId)))
      return reject(runtime, extensionId, "A board lane needs distinct dedicated commands with readOnly: true.");

    // A valid dedicated handler remains lane-only while its view is disabled or its claim conflicts.
    commands.add(queryHandlerId);
    if (disclosureHandlerId) commands.add(disclosureHandlerId);

    return [{ extensionId, lane, targetOwner, queryHandlerId, disclosureHandlerId }];
  });
  runtime.boardLanes = eligible.flatMap(({ extensionId, lane, targetOwner, queryHandlerId, disclosureHandlerId }) => {
    // Disabling a board or enabling a competing package must not prevent a project runtime refresh.
    const peers = eligible.filter(
      (claim) => claim.targetOwner === targetOwner && claim.lane.target.id === lane.target.id,
    );
    if (peers.length > 1) {
      const duplicate = peers.filter((peer) => peer.extensionId === extensionId).length > 1;
      return reject(
        runtime,
        extensionId,
        "Only one lane provider can target a kanban view.",
        duplicate ? "error" : "warning",
      );
    }

    const view = runtime.views.find((item) => item.extensionId === targetOwner && item.localId === lane.target.id);
    if (!view && isolatedSource && targetOwner !== extensionId) return [];
    if (view?.contribution.body.kind !== "kanban")
      return reject(
        runtime,
        extensionId,
        "Board lane target must be an enabled kanban view.",
        targetOwner === extensionId ? "error" : "warning",
      );
    return [
      {
        extensionId,
        viewId: view.id,
        columnGrouping: lane.columnGrouping,
        queryHandlerId,
        disclosureHandlerId,
        refreshEventIds: refreshEventIds(lane.refreshEvents, extensionId),
      },
    ];
  });
};
