import { defineCommand, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { reviewsChanged } from "./events";
import { readPreview } from "./preview";
import { catalog, decisionFor, imagePath, manifest, screenshot } from "./reviews";
import type { Decision, Review } from "./types";

const gallery = async (ctx: ExtensionContextBase) => {
  const files = ctx.extensionFiles;
  if (!files || !(await files.exists(manifest))) return [];
  return catalog(JSON.parse(await files.readText(manifest)));
};

const key = (fingerprint: string) => `visual-review:${fingerprint}`;
export const reviewCommands = {
  "visual-reviews.list": defineCommand({
    id: "visual-reviews.list",
    title: "List visual reviews",
    readOnly: true,
    cli: true,
    async run(ctx): Promise<Review[]> {
      const rows = await gallery(ctx);
      if (!rows.length) return [];
      const { records } = ctx.storage.scope({ type: "project" });
      const saved = await records.readMany(rows.map((row) => records.id(key(row.fingerprint))));
      return rows.map(({ preview, ...row }, index) => {
        const record = saved[index]!;
        return {
          ...row,
          previewExpiresAt: preview?.expiresAt,
          revision: record.revision,
          decision: record.exists && !record.deleted ? (record.value as Decision) : null,
        };
      });
    },
  }),
  "visual-reviews.sync": defineCommand({
    id: "visual-reviews.sync",
    title: "Verify a visual handoff and refresh open galleries",
    cli: true,
    params: { pr: params.number({ required: true }) },
    async run(ctx, { pr }) {
      const row = (await gallery(ctx)).find((item) => item.pr === pr);
      if (!row) throw new Error("No review for this PR. Check the project and publish its screenshots first.");
      await ctx.events.emit(reviewsChanged, {});
      return {
        pr,
        source: row.source,
        screenshots: row.images.length,
        fingerprint: row.fingerprint,
        previewExpiresAt: row.preview?.expiresAt,
      };
    },
  }),
  "visual-reviews.open-preview": defineCommand({
    id: "visual-reviews.open-preview",
    title: "Open live preview",
    params: { fingerprint: params.text({ required: true }) },
    async run(ctx, { fingerprint }) {
      const { activeManagerOrigin, managerOrigin } = await ctx.account.deployment();
      const row = (await gallery(ctx)).find((item) => item.fingerprint === fingerprint);
      const preview = readPreview(row?.preview, activeManagerOrigin ?? managerOrigin);
      if (!preview || Date.parse(preview.expiresAt) <= Date.now())
        throw new Error("This preview is unavailable. Reopen Visual reviews for the latest screenshots.");
      ctx.navigation.open({ kind: "href", href: preview.url });
    },
  }),
  "visual-reviews.image": defineCommand({
    id: "visual-reviews.image",
    title: "Read a review screenshot",
    readOnly: true,
    params: { hash: params.text({ required: true }) },
    async run(ctx, { hash }) {
      const path = imagePath(hash);
      const rows = await gallery(ctx);
      if (!ctx.extensionFiles || !rows.some((row) => row.images.some((image) => image.hash === hash)))
        throw new Error("Reopen Visual reviews to load the latest gallery.");
      return screenshot(await ctx.extensionFiles.readText(path), hash);
    },
  }),
  "visual-reviews.decide": defineCommand({
    id: "visual-reviews.decide",
    title: "Save a visual review decision",
    params: {
      fingerprint: params.text({ required: true }),
      revision: params.text({ required: true }),
      status: params.text({ required: true }),
      comment: params.text({}),
    },
    async run(ctx, { fingerprint, revision, status, comment }) {
      const choice = decisionFor(await gallery(ctx), fingerprint, status, comment);
      const { records, ids } = ctx.storage.scope({ type: "project" });
      const committed = await records.commit({
        operationId: ids.create(),
        edits: [{ recordId: records.id(key(fingerprint)), expectedRevision: revision, replace: choice }],
      });
      if (committed.state === "refused") throw new Error("Another review was saved. Check it before deciding again.");
      await ctx.events.emit(reviewsChanged, {});
      return choice;
    },
  }),
};
