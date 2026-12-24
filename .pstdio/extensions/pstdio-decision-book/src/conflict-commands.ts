import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import type { Report } from "./conflicts";
import { readBook } from "./read";
import { announce, deleteRecord, readRecord, saveRecord } from "./records";

const required = params.text({ required: true });
export const conflictCommands = {
  "conflicts.report": defineCommand({
    id: "conflicts.report",
    title: l10n("book.report", "Report a decision conflict"),
    cli: true,
    mutating: true,
    params: { workspaceId: required, decision: required, other: params.text(), evidence: required },
    async run(ctx, { workspaceId, decision, other, evidence }) {
      const book = await readBook(ctx, { workspaceId });
      const accepted = (id: string) => book.decisions.some((item) => item.id === id && item.stage === "accepted");
      if (!accepted(decision) || (other && (!accepted(other) || other === decision)))
        throw new Error("Choose distinct accepted decisions.");
      if (!evidence.trim()) throw new Error("Describe the disagreement.");
      const report: Report = {
        id: ctx.storage.records.ids.create(),
        workspaceId,
        decision,
        other: other || undefined,
        evidence: evidence.trim(),
      };
      await saveRecord(ctx.storage, "conflict", report);
      await announce(ctx, workspaceId);
      return report;
    },
  }),
  "conflicts.resolve": defineCommand({
    id: "conflicts.resolve",
    title: l10n("book.resolveConflict", "Resolve a reported conflict"),
    cli: true,
    mutating: true,
    params: { workspaceId: required, id: required },
    async run(ctx, { workspaceId, id }) {
      const { record, value } = await readRecord<Report>(ctx.storage, "conflict", id);
      if (!value || value.workspaceId !== workspaceId) throw new Error("Conflict not found in this workspace.");
      await deleteRecord(ctx.storage, "conflict", id, record.revision);
      await announce(ctx, workspaceId);
      return { id };
    },
  }),
};
