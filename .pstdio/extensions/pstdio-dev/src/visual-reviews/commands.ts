import { defineCommand, type ExtensionContextBase, params } from "@pstdio/sdk/extensions";
import { reviewsChanged } from "./events";
import { key, listReviews, snapshot } from "./history";
import { requestMerge } from "./merge";
import { readPreview } from "./preview";
import { catalog, decisionFor, imagePath, manifest, screenshot } from "./reviews";
import { type Decision, historyLimit, type Review } from "./types";

const gallery = async (ctx: ExtensionContextBase) => {
  const files = ctx.extensionFiles;
  if (!files || !(await files.exists(manifest))) return [];
  return catalog(JSON.parse(await files.readText(manifest)));
};

const saveDecision = async (ctx: ExtensionContextBase, fingerprint: string, choice: Decision, revision?: string) => {
  const { records, ids } = ctx.storage.scope({ type: "project" });
  const recordId = records.id(key(fingerprint));
  const [current] = await records.readMany([recordId]);
  const saved = snapshot(current!);
  if (choice.status === "implemented" && saved.decision?.status !== "approved")
    throw new Error("Only an approved review can be marked implemented.");
  const previous = saved.decisions.slice(0, historyLimit - 1);
  const replace = { ...choice, at: new Date().toISOString(), previous };
  const committed = await records.commit({
    operationId: ids.create(),
    edits: [{ recordId, expectedRevision: revision ?? saved.revision, replace }],
  });
  if (committed.state === "refused") throw new Error("Another review was saved. Check it before deciding again.");
  await ctx.events.emit(reviewsChanged, {});
};

export const reviewCommands = {
  "visual-reviews.list": defineCommand({
    id: "visual-reviews.list",
    title: "List visual reviews",
    readOnly: true,
    cli: true,
    async run(ctx): Promise<Review[]> {
      return listReviews(ctx, await gallery(ctx));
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
      const rows = await gallery(ctx);
      const choice = decisionFor(rows, fingerprint, status, comment);
      await saveDecision(ctx, fingerprint, choice, revision);
      if (choice.status === "approved") await requestMerge(ctx, rows.find((row) => row.fingerprint === fingerprint)!);
      return choice;
    },
  }),
  "visual-reviews.implemented": defineCommand({
    id: "visual-reviews.implemented",
    title: "Mark an approved review implemented after its PR merges",
    cli: true,
    params: { pr: params.number({ required: true }) },
    async run(ctx, { pr }) {
      const row = (await gallery(ctx)).find((item) => item.pr === pr);
      if (!row) throw new Error(`No review for PR #${pr}.`);
      await saveDecision(ctx, row.fingerprint, { status: "implemented" });
      return { pr, status: "implemented" };
    },
  }),
};
