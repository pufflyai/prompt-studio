import { commandRef, defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { applyAmendment, prepareAmendment } from "./amendments";
import { type Verdict, verdictSchema } from "./audit";
import { displayFields } from "./decision-list";
import {
  advance,
  type Change,
  capture,
  changeSchema,
  type Decision,
  type Proposal,
  proposalSchema,
  ruleRefs,
} from "./decisions";
import { allocateId, checkUniqueIds, checkWorkspaceIds } from "./identities";
import { type Book, findRule, removalOperations, stableRef } from "./model";
import { requireBook } from "./read";
import {
  type Amendment,
  amendmentDigest,
  announce,
  commitEdits,
  digest,
  readRecord,
  recordEdit,
  saveRecord,
} from "./records";
import { readProjectText, readRepository } from "./repository";

interface CanvasBuild {
  status: string;
  canvas?: { id: string; error?: string; items: { preview: { revision: string } }[] };
}
const readCanvas = commandRef<{ canvas: string }, CanvasBuild>({ extensionId: "pstdio.canvas", id: "canvas.read" });
// Canvas retains IDs after a source directory moves. Its longest configured prefix wins.
async function matchesCanvas(root: string, path: string, id: string) {
  if (id === path) return true;
  const config = await readProjectText(root, ".canvas/ids.json").catch(() => null);
  if (!config) return false;
  const mappings = JSON.parse(config) as Record<string, string>;
  const prefix = Object.keys(mappings)
    .filter((key) => key.endsWith("/") && path.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];
  return !!prefix && mappings[prefix] + path.slice(prefix.length) === id;
}
async function buildRevision(ctx: ExtensionContextBase, root: string, path: string) {
  const result = await ctx.commands.execute(readCanvas, { params: { canvas: path } });
  // Canvas falls back to the first design if the requested file was removed.
  const canvas = result.ok && result.value?.status === "ready" ? result.value.canvas : undefined;
  if (
    !canvas ||
    canvas.error ||
    !canvas.items?.length ||
    !canvas.items[0].preview?.revision ||
    !(await matchesCanvas(root, path, canvas.id))
  )
    throw new Error(`No usable Canvas build for ${path}. Enable UI Canvas and rebuild the project before reviewing.`);
  return { id: canvas.id, revision: canvas.items[0].preview.revision };
}
const inspect = async (ctx: ExtensionContextBase, root: string, proposal: Proposal, workspaceId: string) => {
  const home = await ctx.workspaces.getDefault();
  if (home?.id !== workspaceId || home.rootPath !== root)
    throw new Error("Review this Canvas in the project’s default workspace so the build matches the decision.");
  const path = proposal.canvas;
  const source = await readProjectText(root, path);
  if (!source) throw new Error("Canvas source missing. Check the workspace and preview path.");
  const build = await buildRevision(ctx, root, path);
  return { path, resourceId: build.id, preview: digest({ source, build }) };
};
const validateLink = (book: Book, proposal: Proposal) => {
  for (const ref of ruleRefs(proposal)) if (!findRule(book.rules, ref)) throw new Error(`Unknown rule ${ref}.`);
  if (!proposal.ref) return;
  const rule = findRule(book.rules, proposal.ref);
  if (!rule) throw new Error("Choose an existing rule.");
  if (proposal.conflict && rule.statement.split(proposal.conflict).length !== 2)
    throw new Error("Quote a unique part of the current rule. Reopen the proposal if the rule changed.");
};
const identify = {
  workspaceId: params.text({ required: true }),
  id: params.text({ required: true }),
  version: params.number({ required: true }),
};
const load = async (ctx: ExtensionContextBase, input: { workspaceId: string; id: string; version: number }) => {
  const { record, value } = await readRecord<Decision>(ctx.storage, "decision", stableRef(input.id));
  if (!value || value.workspaceId !== input.workspaceId || value.history.length !== input.version)
    throw new Error("Decision changed or unavailable. Refresh before reviewing.");
  return { item: value, revision: record.revision };
};

async function saveResolution(
  ctx: ExtensionContextBase,
  snapshot: Awaited<ReturnType<typeof readRepository>>,
  item: Decision,
  revision: string,
) {
  const p = item.proposal!;
  const book = requireBook(snapshot.book);
  const before = findRule(book.rules, p.ref)!;
  const after = { ...before, statement: before.statement.replace(p.conflict, () => p.choice) };
  const amendment = prepareAmendment(book, snapshot, {
    id: ctx.storage.ids.create(),
    title: p.question,
    reason: p.rationale || p.context || p.choice,
    operations: [{ type: "AMEND", before, after }],
  });
  // A stale decision must never leave behind an independent amendment.
  const edits = await Promise.all([
    recordEdit(ctx.storage, "decision", item, revision),
    recordEdit(ctx.storage, "amendment", amendment),
  ]);
  await commitEdits(ctx.storage, edits);
  await applyAmendment(ctx, { id: amendment.id, expectedDigest: amendmentDigest(amendment) });
}
// Someone else may be applying the same change. Replacing their record would hide how far they got.
async function applyOnce(ctx: ExtensionContextBase, amendment: Amendment) {
  const { value, record } = await readRecord<Amendment>(ctx.storage, "amendment", amendment.id);
  const pending = value && !value.appliedRevision ? value : undefined;
  if (!pending) await saveRecord(ctx.storage, "amendment", amendment, record.revision);
  await applyAmendment(ctx, { id: amendment.id, expectedDigest: amendmentDigest(pending ?? amendment) });
}
export const decisionCommands = {
  "decisions.accept": defineCommand({
    id: "decisions.accept",
    title: l10n("book.accept", "Accept a proposed rule"),
    mutating: true,
    params: {
      workspaceId: params.text({ required: true }),
      id: params.text({ required: true }),
      bookDigest: params.text({ required: true }),
    },
    async run(ctx, input) {
      const snapshot = await readRepository(ctx);
      const { workspaceId } = input;
      const id = stableRef(input.id);
      if (workspaceId !== snapshot.workspaceId || input.bookDigest !== snapshot.digest)
        throw new Error("The book changed. Refresh before accepting.");
      const book = requireBook(snapshot.book);
      const before = findRule(book.rules, id);
      if (!before) throw new Error(`Unknown rule ${id}.`);
      await checkWorkspaceIds(ctx.storage, [id], workspaceId);
      if (before.status !== "proposed") throw new Error("This rule is already accepted.");
      const amendment = prepareAmendment(book, snapshot, {
        // Retrying after a failed write reuses the same history record.
        id: digest([workspaceId, id, "accept", snapshot.digest]),
        title: `Accept ${id} · ${before.title}`,
        reason: "Accept the proposed rule as written.",
        operations: [{ type: "AMEND", before, after: { ...before, status: "accepted" } }],
      });
      await applyOnce(ctx, amendment);
    },
  }),
  "decisions.discard": defineCommand({
    id: "decisions.discard",
    title: l10n("book.discard", "Discard an entry or alternative"),
    mutating: true,
    params: {
      ...identify,
      bookDigest: params.text({ required: true }),
      alternative: params.boolean({ required: true }),
    },
    async run(ctx, input) {
      const snapshot = await readRepository(ctx);
      const { workspaceId, alternative } = input;
      const id = stableRef(input.id);
      if (workspaceId !== snapshot.workspaceId || input.bookDigest !== snapshot.digest)
        throw new Error("The book changed. Refresh before discarding.");
      const book = requireBook(snapshot.book);
      const before = findRule(book.rules, id);
      const type = alternative ? "discard-alternative" : "discard";
      if (!before) {
        const { item, revision } = await load(ctx, input);
        await saveRecord(ctx.storage, "decision", advance(item, { type }), revision);
        await announce(ctx, workspaceId);
        return;
      }
      await checkWorkspaceIds(ctx.storage, [id], workspaceId);
      if (alternative && !before.alternative) throw new Error("No alternative to discard.");
      const { alternative: removed, ...after } = before;
      const amendment = prepareAmendment(book, snapshot, {
        // Retrying after a failed write reuses the same history record.
        id: digest([workspaceId, id, type, snapshot.digest]),
        title: alternative ? `Discard alternative for ${id}` : `Remove ${id} · ${before.title}`,
        reason: alternative
          ? `Remove “${removed}” and retain the current choice.`
          : "Remove the entry and update incoming references.",
        operations: alternative ? [{ type: "AMEND", before, after }] : removalOperations(book, before),
      });
      await applyOnce(ctx, amendment);
    },
  }),
  "decisions.capture": defineCommand({
    id: "decisions.capture",
    title: l10n("book.capture", "Capture an idea"),
    cli: true,
    mutating: true,
    params: {
      workspaceId: params.text({ required: true }),
      idea: params.longText({ required: true }),
      description: params.longText(),
      proposal: params.json<Proposal>(),
      audit: params.json<Verdict>(),
    },
    async run(ctx, input) {
      const snapshot = await readRepository(ctx, input.workspaceId);
      const book = requireBook(snapshot.book);
      let item = capture("", snapshot.workspaceId, input.idea, input.description);
      if (input.audit) item = advance(item, verdictSchema.parse(input.audit));
      if (input.proposal) {
        const proposal = proposalSchema.parse(input.proposal);
        validateLink(book, proposal);
        item = advance(item, { type: "propose", proposal });
      }
      item.id = await allocateId(ctx.storage, book);
      const slot = await readRecord<Decision>(ctx.storage, "decision", item.id);
      if (slot.value) {
        throw new Error("Another idea was added. Submit again.");
      }

      await saveRecord(ctx.storage, "decision", item, slot.record.revision);
      await announce(ctx, item.workspaceId);
      return { ...item, ...displayFields(item) };
    },
  }),
  "decisions.preview": defineCommand({
    id: "decisions.preview",
    title: l10n("book.preview", "Inspect decision Canvas"),
    cli: true,
    params: identify,
    async run(ctx, input) {
      const { item } = await load(ctx, input);
      if (!item.proposal?.canvas) throw new Error("Link a Canvas first.");
      const { root } = await readRepository(ctx, item.workspaceId);
      return inspect(ctx, root, item.proposal, item.workspaceId);
    },
  }),
  "decisions.change": defineCommand({
    id: "decisions.change",
    title: l10n("book.decide", "Review a decision"),
    cli: true,
    mutating: true,
    params: {
      ...identify,
      change: params.json<Change, { required: true }>({ required: true }),
    },
    async run(ctx, input) {
      const { item, revision } = await load(ctx, input);
      const change = changeSchema.parse(input.change);
      const next = advance(item, change);
      if (
        (change.type === "approve" || change.type === "verify") &&
        next.proposal?.canvas &&
        ctx.invocation.source !== "dashboard"
      )
        throw new Error("Review visual decisions in the Decision Book dashboard.");
      const snapshot = await readRepository(ctx, item.workspaceId);
      const book = requireBook(snapshot.book);
      checkUniqueIds([item], book.rules.map((rule) => rule.ref));
      if (next.proposal && (change.type === "propose" || change.type === "approve")) {
        validateLink(book, next.proposal);
      }
      if (
        (change.type === "approve" || change.type === "verify") &&
        next.proposal?.canvas &&
        change.preview !== (await inspect(ctx, snapshot.root, next.proposal, item.workspaceId)).preview
      )
        throw new Error("Canvas changed. Review the current design again.");
      if (change.type === "approve" && change.draftAmendment) await saveResolution(ctx, snapshot, next, revision);
      else await saveRecord(ctx.storage, "decision", next, revision);
      await announce(ctx, item.workspaceId);
      return { ...next, ...displayFields(next) };
    },
  }),
};
