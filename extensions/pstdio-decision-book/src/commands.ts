import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { amendmentCommands, saveAmendment } from "./amendments";
import { conflictCommands } from "./conflict-commands";
import { decisionCommands } from "./decision-commands";
import { displayFields, matchesId } from "./decision-list";
import { precedents } from "./decisions";
import { draftCommands, submitDraft } from "./draft-commands";
import { acceptanceConditions, draftChapterFor, splitRefs } from "./forms";
import { readGuidelines } from "./guidelines";
import { allocateId } from "./identities";
import { bookCommands } from "./import";
import {
  chapterSchema,
  emptyBook,
  resolveRule,
  type Operation,
  operationIssues,
  ruleSchema,
} from "./model";
import { readBook, requireBook } from "./read";
import { announce } from "./records";
import { bookDigest, readRepository, resolveWorkspace, writeRepository } from "./repository";
import { reviewCommands } from "./review-commands";

const createChapter = defineCommand({
  id: "chapters.create",
  title: l10n("book.chapter.add", "Add a book chapter"),
  cli: true,
  mutating: true,
  params: {
    workspaceId: params.text(),
    title: params.text({ required: true }),
    group: params.text({ required: true }),
  },
  async run(ctx, input) {
    const snapshot = await readRepository(ctx, input.workspaceId);
    const book = requireBook(snapshot.book);
    const nextId = Math.max(0, ...book.chapters.map((item) => item.id)) + 1;
    const chapter = chapterSchema.parse({ id: nextId, title: input.title, group: input.group });
    await writeRepository(ctx, snapshot.workspaceId, snapshot.content, {
      ...book,
      chapters: [...book.chapters, chapter],
    });
    await announce(ctx, snapshot.workspaceId);
    return chapter;
  },
});

export const commands = {
  ...decisionCommands,
  ...conflictCommands,
  ...reviewCommands,
  ...amendmentCommands,
  ...bookCommands,
  ...draftCommands,
  read: defineCommand({
    id: "read",
    title: l10n("book.read", "Read the decision book"),
    cli: true,
    params: { workspaceId: params.text(), query: params.text() },
    async run(ctx, input) {
      const data = await readBook(ctx, input);
      return { ...data, decisions: data.decisions.map((row) => ({ ...row, ...displayFields(row) })) };
    },
  }),
  guidelines: defineCommand({
    id: "guidelines",
    title: l10n("book.guidelines.read", "Read the implementation guidelines"),
    cli: true,
    params: { workspaceId: params.text(), id: params.text() },
    async run(ctx, { workspaceId, id }) {
      const { root } = await resolveWorkspace(ctx, workspaceId);
      const guides = await readGuidelines(root);
      if (!id) return guides;
      const guide = guides.filter((entry) => entry.id === id || entry.number === id);
      if (!guide.length) throw new Error(`Guideline not found: ${id}`);
      return guide;
    },
  }),
  "book.digest": defineCommand({
    id: "book.digest",
    title: l10n("book.digest", "Check the book file for changes"),
    params: { workspaceId: params.text({ required: true }) },
    async run(ctx, input) {
      const { root } = await resolveWorkspace(ctx, input.workspaceId);
      return { digest: await bookDigest(root) };
    },
  }),
  "workspace.select": defineCommand({
    id: "workspace.select",
    title: l10n("book.workspace.select", "Choose a book workspace"),
    cli: true,
    mutating: true,
    params: { workspaceId: params.text({ required: true }) },
    async run(ctx, input) {
      await resolveWorkspace(ctx, input.workspaceId);
      await ctx.settings.set("workspaceId", input.workspaceId);
      await announce(ctx, input.workspaceId);
      return readBook(ctx, input);
    },
  }),
  initialize: defineCommand({
    id: "initialize",
    title: l10n("book.initialize", "Initialize a canonical book"),
    cli: true,
    mutating: true,
    params: { workspaceId: params.text(), title: params.text({ required: true }) },
    async run(ctx, input) {
      const snapshot = await readRepository(ctx, input.workspaceId);
      if (snapshot.book) throw new Error("A canonical book already exists.");
      const book = { ...emptyBook(), chapters: [{ id: 1, title: input.title, group: "Core" as const }] };
      await writeRepository(ctx, snapshot.workspaceId, null, book);
      await announce(ctx, snapshot.workspaceId);
      return readBook(ctx, { workspaceId: snapshot.workspaceId });
    },
  }),
  "chapters.create": createChapter,
  "drafts.submit": defineCommand({
    id: "drafts.submit",
    title: l10n("book.draft.submit", "Submit an authoring draft"),
    mutating: true,
    params: {
      workspaceId: params.text({ required: true }),
      chapter: params.number({ required: true }),
      mode: params.text({ required: true }),
      expectedRevision: params.text({ required: true }),
      values: params.json<Record<string, unknown>, { required: true }>({ required: true }),
    },
    async run(ctx, input) {
      const mode = z.enum(["rule", "chapter"]).parse(input.mode);
      const snapshot = await readRepository(ctx, input.workspaceId);
      const book = requireBook(snapshot.book);
      const workspaceId = snapshot.workspaceId;
      const { values, chapter } = input;
      const draft = {
        workspaceId,
        chapter: draftChapterFor(mode, chapter),
        values,
        expectedRevision: input.expectedRevision,
        invocationId: ctx.invocationId,
      };
      if (mode === "chapter") {
        const { title, group } = chapterSchema.omit({ id: true }).parse(values);
        return submitDraft(ctx, draft, async () => createChapter.run(ctx, { workspaceId, title, group }));
      }
      const target = book.chapters.find((item) => item.id === chapter);
      if (!target) throw new Error("Choose an existing chapter.");
      const related: string[] = [];
      for (const ref of splitRefs(values.related)) {
        const linked = resolveRule(book.rules, ref);
        if (!linked) {
          return { refused: { reason: `Unknown rule ${ref}.`, revision: input.expectedRevision } };
        }
        related.push(linked.ref);
      }

      const rule = ruleSchema.parse({
        ref: await allocateId(ctx.storage, book),
        chapter,
        level: 2,
        title: values.title,
        statement: values.statement,
        rationale: "",
        status: "proposed",
        section: "Behavior",
        acceptance: acceptanceConditions(values.acceptance),
        related,
        governing: [],
      });
      const reason = z.string().trim().min(1).parse(values.reason);
      const operations: Operation[] = [{ type: "ADD", before: null, after: rule }];
      const issues = operationIssues(book, operations);
      if (issues.length) return { refused: { reason: issues.join("\n"), revision: input.expectedRevision } };
      const id = ctx.storage.ids.create();
      return submitDraft(ctx, { ...draft, proof: { kind: "amendment", id } }, async () =>
        saveAmendment(
          ctx,
          {
            workspaceId,
            title: `Add ${rule.title}`,
            reason,
            operations,
          },
          id,
        ),
      );
    },
  }),
  get: defineCommand({
    id: "get",
    title: l10n("book.rule.get", "Retrieve a rule"),
    cli: true,
    params: { workspaceId: params.text(), reference: params.text({ required: true }) },
    async run(ctx, input) {
      const data = await readBook(ctx, { workspaceId: input.workspaceId });
      const decision = data.decisions.find((row) => matchesId(row, input.reference));
      if (!decision) {
        throw new Error(`Decision not found: ${input.reference}`);
      }

      const fields = displayFields(decision);
      const rule = resolveRule(data.rules, input.reference);
      if (!rule) {
        return { decision, ...fields };
      }

      return {
        rule,
        ...fields,
        localDecisions: precedents(data.decisions, rule.ref),
      };
    },
  }),

  "rules.validate": defineCommand({
    id: "rules.validate",
    title: l10n("book.rule.validate", "Validate a rule"),
    cli: true,
    params: { rule: params.json({ required: true }) },
    run: (_ctx, input) => ruleSchema.parse(input.rule),
  }),
};
