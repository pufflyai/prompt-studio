import { commandRef, defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { prepareAmendment } from "./amendments";
import { type Verdict, verdictSchema } from "./audit";
import { nextId } from "./decision-list";
import {
  advance,
  type Change,
  capture,
  changeSchema,
  currentAlternative,
  type Decision,
  normalizeDecision,
  type Proposal,
  proposalSchema,
  ruleRefs,
  tabCanvas,
} from "./decisions";
import { type Book, findRule, removalOperations } from "./model";
import { requireBook } from "./read";
import { pendingDiscard } from "./read-index";
import {
  type Amendment,
  announce,
  commitEdits,
  digest,
  listRecords,
  readRecord,
  recordEdit,
  saveRecord,
} from "./records";
import { readRepository, readWorkingText } from "./repository";

interface CanvasBuild {
  status: string;
  canvas?: { id: string; error?: string; items: { preview: { revision: string } }[] };
}
const readCanvas = commandRef<{ canvas: string }, CanvasBuild>({ extensionId: "pstdio.canvas", id: "canvas.read" });
// Canvas retains IDs after a source directory moves. Its longest configured prefix wins.
async function matchesCanvas(ctx: ExtensionContextBase, root: string, path: string, id: string) {
  if (id === path) return true;
  const config = await readWorkingText(ctx, root, ".canvas/ids.json").catch(() => null);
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
    !(await matchesCanvas(ctx, root, path, canvas.id))
  )
    throw new Error(`No usable Canvas build for ${path}. Enable UI Canvas and rebuild the project before reviewing.`);
  return { id: canvas.id, revision: canvas.items[0].preview.revision };
}
const inspect = async (ctx: ExtensionContextBase, root: string, proposal: Proposal, workspaceId: string) => {
  const home = await ctx.workspaces.getDefault();
  if (home?.id !== workspaceId || (home.rootPath ?? home.root_path) !== root)
    throw new Error("Review this Canvas in the project’s default workspace so the build matches the decision.");
  const path = proposal.canvas;
  const paths =
    path === tabCanvas
      ? [path, ...["adaptive-tabs.tsx", "visible-tabs.ts"].map((file) => path.replace("tabs.canvas.tsx", file))]
      : [path];
  const sources = await Promise.all(paths.map((file) => readWorkingText(ctx, root, file)));
  if (!sources.every(Boolean)) throw new Error("Canvas source missing. Check the workspace and preview path.");
  const build = await buildRevision(ctx, root, path);
  return { path, resourceId: build.id, preview: digest({ sources, build }) };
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
  const { record, value } = await readRecord<Decision>(ctx.storage, "decision", input.id);
  if (!value || value.workspaceId !== input.workspaceId || value.history.length !== input.version)
    throw new Error("Decision changed or unavailable. Refresh before reviewing.");
  return { item: normalizeDecision(value), revision: record.revision };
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
    id: ctx.storage.records.ids.create(),
    title: p.question,
    reason: p.rationale || p.context || p.choice,
    operations: [{ type: "AMEND", before, after }],
  });
  // A stale decision must never leave behind an independent amendment.
  const edits = await Promise.all([
    recordEdit(ctx.storage, "decision", item, revision),
    recordEdit(ctx.storage, "suggestion", amendment),
  ]);
  await commitEdits(ctx.storage, edits);
}
async function stageLocalDiscard(
  ctx: ExtensionContextBase,
  input: Parameters<typeof load>[1],
  type: "discard" | "discard-alternative",
) {
  const { item, revision } = await load(ctx, input);
  if (item.pendingDiscard?.type === type) return;
  if (item.pendingDiscard) throw new Error("Review the pending discard for this entry first.");
  if (item.stage === "discarded" || (type === "discard-alternative" && !currentAlternative(item)))
    throw new Error("This entry changed.");
  await saveRecord(
    ctx.storage,
    "decision",
    { ...item, pendingDiscard: { type, at: new Date().toISOString() } },
    revision,
  );
}
function hasRemoval(pending: Amendment[], id: string) {
  return pending
    .flatMap((a) => a.operations)
    .some((op) => op.before?.ref === id && (op.type === "REMOVE" || (op.before.alternative && !op.after?.alternative)));
}
export const decisionCommands = {
  "decisions.withdraw": defineCommand({
    id: "decisions.withdraw",
    title: l10n("book.withdraw", "Withdraw workspace discard"),
    mutating: true,
    params: { ...identify, digest: params.text({ required: true }) },
    async run(ctx, input) {
      const { item, revision } = await load(ctx, input);
      if (pendingDiscard(item)[0]?.digest !== input.digest) throw new Error("The pending discard changed.");
      delete item.pendingDiscard;
      await saveRecord(ctx.storage, "decision", item, revision);
      await announce(ctx, item.workspaceId);
    },
  }),
  "decisions.stage-discard": defineCommand({
    id: "decisions.stage-discard",
    title: l10n("book.stageDiscard", "Propose discarding an entry or alternative"),
    mutating: true,
    params: {
      ...identify,
      bookDigest: params.text({ required: true }),
      alternative: params.boolean({ required: true }),
    },
    async run(ctx, input) {
      const snapshot = await readRepository(ctx);
      const { id, workspaceId, alternative } = input;
      if (workspaceId !== snapshot.workspaceId || input.bookDigest !== snapshot.digest)
        throw new Error("The book changed. Refresh before discarding.");
      const book = requireBook(snapshot.book);
      const before = findRule(book.rules, id);
      const type = alternative ? "discard-alternative" : "discard";
      if (!before) {
        await stageLocalDiscard(ctx, input, type);
      } else {
        if (alternative && !before.alternative) throw new Error("No alternative to discard.");
        const existing = await listRecords<Amendment>(ctx.storage, "suggestion");
        const pending = existing.filter((a) => a.workspaceId === workspaceId && !a.appliedRevision);
        const { alternative: removed, ...after } = before;
        const amendment = prepareAmendment(book, snapshot, {
          id: digest([workspaceId, id, type, snapshot.digest, pending.map((a) => a.id).sort()]),
          title: alternative ? `Discard alternative for ${id}` : `Remove ${id} · ${before.title}`,
          reason: alternative
            ? `Remove “${removed}” and retain the current choice.`
            : "Remove the entry and update incoming references.",
          operations: alternative ? [{ type: "AMEND", before, after }] : removalOperations(book, before),
        });
        if (pending.some((a) => digest(a.operations) === digest(amendment.operations))) return;
        if (hasRemoval(pending, id))
          throw new Error("These removals overlap. Review the existing proposal in Pending changes.");
        await saveRecord(ctx.storage, "suggestion", amendment);
      }
      await announce(ctx, workspaceId);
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
      const id = nextId(await listRecords<Decision>(ctx.storage, "decision"));
      const slot = await readRecord<Decision>(ctx.storage, "decision", id);
      if (slot.value) throw new Error("Another idea was added. Submit again.");
      let item = capture(id, snapshot.workspaceId, input.idea, input.description);
      if (input.audit) item = advance(item, verdictSchema.parse(input.audit));
      if (input.proposal) {
        const proposal = proposalSchema.parse(input.proposal);
        validateLink(book, proposal);
        item = advance(item, { type: "propose", proposal });
      }
      await saveRecord(ctx.storage, "decision", item, slot.record.revision);
      await announce(ctx, item.workspaceId);
      return item;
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
      expectedDigest: params.text(),
      change: params.json<Change, { required: true }>({ required: true }),
    },
    async run(ctx, input) {
      const { item, revision } = await load(ctx, input);
      const change = changeSchema.parse(input.change);
      const pending = pendingDiscard(item)[0];
      if (input.expectedDigest !== undefined || (pending && ["discard", "discard-alternative"].includes(change.type))) {
        if (!pending || pending.digest !== input.expectedDigest || pending.local.change.type !== change.type)
          throw new Error("The pending discard changed. Review it again.");
      }
      const next = advance(item, change);
      if (
        (change.type === "approve" || change.type === "verify") &&
        next.proposal?.canvas &&
        ctx.invocation.source !== "dashboard"
      )
        throw new Error("Review visual decisions in the Decision Book dashboard.");
      const snapshot = await readRepository(ctx, item.workspaceId);
      if (next.proposal && (change.type === "propose" || change.type === "approve"))
        validateLink(requireBook(snapshot.book), next.proposal);
      if (
        (change.type === "approve" || change.type === "verify") &&
        next.proposal?.canvas &&
        change.preview !== (await inspect(ctx, snapshot.root, next.proposal, item.workspaceId)).preview
      )
        throw new Error("Canvas changed. Review the current design again.");
      if (change.type === "approve" && change.draftAmendment) await saveResolution(ctx, snapshot, next, revision);
      else await saveRecord(ctx.storage, "decision", next, revision);
      await announce(ctx, item.workspaceId);
      return next;
    },
  }),
};
