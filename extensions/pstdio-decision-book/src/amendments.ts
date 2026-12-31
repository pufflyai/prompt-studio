import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { DraftSubmissionRefused } from "./draft-commands";
import { checkWorkspaceIds } from "./identities";
import {
  applyOperations,
  dateRules,
  type Operation,
  operationIssues,
  operationSchema,
  reconcileOperations,
  serializeBook,
} from "./model";
import { requireBook } from "./read";
import { type Amendment, amendmentDigest, announce, deleteRecord, digest, readRecord, saveRecord } from "./records";
import { readRepository, writeRepository } from "./repository";

export function prepareAmendment(
  book: ReturnType<typeof requireBook>,
  snapshot: { workspaceId: string; digest: string },
  input: Pick<Amendment, "id" | "title" | "reason" | "operations"> & { createdAt?: string },
) {
  const operations = z.array(operationSchema).min(1).parse(input.operations);
  const issues = operationIssues(book, operations);
  if (issues.length) throw new DraftSubmissionRefused(issues.join("\n"));
  const now = new Date().toISOString();
  const amendment: Amendment = {
    id: input.id,
    workspaceId: snapshot.workspaceId,
    title: input.title.trim(),
    reason: input.reason.trim(),
    baseRevision: snapshot.digest,
    operations,
    reviewedDigest: null,
    appliedRevision: null,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
  };
  return amendment;
}
export const saveAmendment = async (
  ctx: ExtensionContextBase,
  input: {
    workspaceId?: string;
    id?: string;
    title: string;
    reason: string;
    operations: Operation[];
    expectedRevision?: string;
  },
  plannedId?: string,
) => {
  const snapshot = await readRepository(ctx, input.workspaceId);
  const book = requireBook(snapshot.book);
  const previous = input.id ? await readRecord<Amendment>(ctx.storage, "amendment", input.id) : null;
  if (input.id && !previous?.value) throw new Error("Amendment no longer exists.");
  if (previous?.value && previous.value.workspaceId !== snapshot.workspaceId)
    throw new Error("Amendment belongs to another workspace.");
  if (previous?.value?.application && !previous.value.appliedRevision)
    throw new Error("Application is pending. Retry Apply or cancel the application first.");
  if (previous?.value?.appliedRevision)
    throw new Error("Applied amendments cannot be edited. Create another amendment.");
  const amendment = prepareAmendment(book, snapshot, {
    ...input,
    id: input.id ?? plannedId ?? ctx.storage.ids.create(),
    createdAt: previous?.value?.createdAt,
  });
  await saveRecord(
    ctx.storage,
    "amendment",
    amendment,
    input.expectedRevision ?? previous?.record.revision,
  );
  await announce(ctx, snapshot.workspaceId);
  return amendment;
};

export async function applyAmendment(ctx: ExtensionContextBase, input: { id: string; expectedDigest: string }) {
  const { record, value } = await readRecord<Amendment>(ctx.storage, "amendment", input.id);
  if (!value) throw new Error("Amendment not found.");
  if (amendmentDigest(value) !== input.expectedDigest) throw new Error("Amendment changed. Inspect its new content.");
  if (value.appliedRevision) return value;
  const snapshot = await readRepository(ctx, value.workspaceId);
  if (value.application?.afterDigest === snapshot.digest) {
    const recovered = { ...value, appliedRevision: snapshot.digest, updatedAt: new Date().toISOString() };
    await saveRecord(ctx.storage, "amendment", recovered, record.revision);
    await announce(ctx, value.workspaceId);
    return recovered;
  }
  const current = requireBook(snapshot.book);
  // Trying the same write again must give the same book, or an interrupted one could not be recognized.
  const { application: earlier } = value;
  const at = (earlier?.beforeDigest === snapshot.digest && earlier.at) || new Date().toISOString();
  const book = dateRules(current, applyOperations(current, value.operations), at);
  await checkWorkspaceIds(ctx.storage, value.operations.flatMap((op) => op.type === "ADD" ? [op.after!.ref] : []));
  const application = { beforeDigest: snapshot.digest, afterDigest: digest(serializeBook(book)), at };
  await saveRecord(ctx.storage, "amendment", { ...value, application }, record.revision);
  const prepared = await readRecord<Amendment>(ctx.storage, "amendment", value.id);
  if (
    !prepared.value ||
    amendmentDigest(prepared.value) !== input.expectedDigest ||
    digest(prepared.value.application) !== digest(application)
  )
    throw new Error("Application changed before writing. Reload first.");
  const written = await writeRepository(ctx, value.workspaceId, snapshot.content, book);
  const next = { ...value, application, appliedRevision: written.digest, updatedAt: new Date().toISOString() };
  await saveRecord(ctx.storage, "amendment", next, prepared.record.revision);
  await announce(ctx, value.workspaceId);
  return { ...next, bookDigest: written.digest };
}

export const amendmentCommands = {
  "amendments.create": defineCommand({
    id: "amendments.create",
    title: l10n("book.change", "Propose rule changes"),
    cli: true,
    mutating: true,
    params: {
      workspaceId: params.text(),
      id: params.text(),
      title: params.text({ required: true }),
      reason: params.longText({ required: true }),
      operations: params.json<Operation[], { required: true }>({ required: true }),
      expectedRevision: params.text(),
    },
    run: (ctx, input) => saveAmendment(ctx, input),
  }),
  "amendments.review": defineCommand({
    id: "amendments.review",
    title: l10n("book.amendment.review", "Review an amendment"),
    cli: true,
    mutating: true,
    params: { id: params.text({ required: true }), expectedDigest: params.text({ required: true }) },
    async run(ctx, input) {
      const { record, value } = await readRecord<Amendment>(ctx.storage, "amendment", input.id);
      if (!value) throw new Error("Amendment not found.");
      if (value.application && !value.appliedRevision)
        throw new Error("Application is pending. Retry Apply or cancel the application first.");
      if (amendmentDigest(value) !== input.expectedDigest)
        throw new Error("Amendment changed. Inspect its new content.");
      const snapshot = await readRepository(ctx, value.workspaceId);
      const issues = operationIssues(requireBook(snapshot.book), value.operations);
      if (issues.length) throw new Error(issues.join("\n"));
      const next = { ...value, reviewedDigest: input.expectedDigest, updatedAt: new Date().toISOString() };
      await saveRecord(ctx.storage, "amendment", next, record.revision);
      await announce(ctx, value.workspaceId);
      return next;
    },
  }),
  "amendments.reconcile": defineCommand({
    id: "amendments.reconcile",
    title: l10n("book.amendment.reconcile", "Reconcile an amendment"),
    cli: true,
    mutating: true,
    params: { id: params.text({ required: true }), expectedDigest: params.text({ required: true }) },
    async run(ctx, input) {
      const { record, value } = await readRecord<Amendment>(ctx.storage, "amendment", input.id);
      if (!value) throw new Error("Amendment not found.");
      if (value.application && !value.appliedRevision)
        throw new Error("Application is pending. Retry Apply or cancel the application first.");
      if (amendmentDigest(value) !== input.expectedDigest) throw new Error("Amendment changed. Reload first.");
      const snapshot = await readRepository(ctx, value.workspaceId);
      const book = requireBook(snapshot.book);
      const operations = reconcileOperations(book, value.operations);
      const issues = operationIssues(book, operations);
      if (issues.length) throw new Error(issues.join("\n"));
      const next = {
        ...value,
        operations,
        baseRevision: snapshot.digest,
        reviewedDigest: null,
        updatedAt: new Date().toISOString(),
      };
      await saveRecord(ctx.storage, "amendment", next, record.revision);
      await announce(ctx, value.workspaceId);
      return next;
    },
  }),
  "amendments.apply": defineCommand({
    id: "amendments.apply",
    title: l10n("book.amendment.apply", "Apply amendment to the book"),
    cli: true,
    mutating: true,
    params: { id: params.text({ required: true }), expectedDigest: params.text({ required: true }) },
    run: applyAmendment,
  }),
  "amendments.cancel-application": defineCommand({
    id: "amendments.cancel-application",
    title: l10n("book.amendment.cancel-application", "Cancel an unapplied application"),
    cli: true,
    mutating: true,
    params: { id: params.text({ required: true }) },
    async run(ctx, { id }) {
      const { record, value } = await readRecord<Amendment>(ctx.storage, "amendment", id);
      if (!value?.application || value.appliedRevision) throw new Error("There is no pending application.");
      const snapshot = await readRepository(ctx, value.workspaceId);
      if (snapshot.digest !== value.application.beforeDigest)
        throw new Error(
          "The file changed. Retry Apply to recover a completed write, or restore its prior content before cancelling.",
        );
      const { application: _application, ...next } = value;
      await saveRecord(ctx.storage, "amendment", next, record.revision);
      await announce(ctx, value.workspaceId);
      return next;
    },
  }),
  "amendments.discard": defineCommand({
    id: "amendments.discard",
    title: l10n("book.amendment.discard", "Discard a local amendment"),
    cli: true,
    mutating: true,
    params: { id: params.text({ required: true }) },
    async run(ctx, { id }) {
      const { value } = await readRecord<Amendment>(ctx.storage, "amendment", id);
      if (!value) throw new Error("Amendment not found.");
      if (value.application && !value.appliedRevision)
        throw new Error("Application is pending. Retry Apply or cancel the application first.");
      if (value.appliedRevision) throw new Error("Applied history cannot be discarded.");
      await deleteRecord(ctx.storage, "amendment", id);
      await announce(ctx, value.workspaceId);
      return { id };
    },
  }),
};
