import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { checkWorkspaceIds } from "./identities";
import { dateRules, parseBook } from "./model";
import { announce } from "./records";
import { readRepository, safePath, writeRepository } from "./repository";

export const bookCommands = {
  "book.import": defineCommand({
    id: "book.import",
    title: l10n("book.import", "Import a decision book"),
    cli: true,
    mutating: true,
    params: {
      workspaceId: params.text(),
      path: params.text({ required: true }),
      expectedDigest: params.text({ required: true }),
    },
    async run(ctx, input) {
      if (!ctx.extensionFiles) throw new Error("Local extension files are unavailable.");
      const book = parseBook(await ctx.extensionFiles.readText(safePath(input.path)));
      const snapshot = await readRepository(ctx, input.workspaceId);
      if (snapshot.digest !== input.expectedDigest) throw new Error("The book changed. Reload before importing.");
      const requiredRetired = [
        ...(snapshot.book?.retired ?? []),
        ...(snapshot.book?.rules
          .filter((rule) => !book.rules.some((next) => next.ref === rule.ref))
          .map((rule) => rule.ref) ?? []),
      ];
      if (requiredRetired.some((ref) => !book.retired.includes(ref)))
        throw new Error(
          "Keep every previously retired or removed rule reference in retired; identities cannot be reused.",
        );
      await checkWorkspaceIds(ctx.storage, book.rules.map((rule) => rule.ref));
      const saved = await writeRepository(ctx, snapshot.workspaceId, snapshot.content, dateRules(snapshot.book, book));
      await announce(ctx, snapshot.workspaceId);
      return {
        workspaceId: saved.workspaceId,
        digest: saved.digest,
        chapters: book.chapters.length,
        rules: book.rules.length,
      };
    },
  }),
  "book.validate": defineCommand({
    id: "book.validate",
    title: l10n("book.validate", "Validate a complete decision book"),
    cli: true,
    params: { path: params.text({ required: true }) },
    async run(ctx, input) {
      if (!ctx.extensionFiles) throw new Error("Local extension files are unavailable.");
      const book = parseBook(await ctx.extensionFiles.readText(safePath(input.path)));
      return {
        chapters: book.chapters.length,
        rules: book.rules.length,
        proposed: book.rules.filter((rule) => rule.status === "proposed").length,
      };
    },
  }),
};
