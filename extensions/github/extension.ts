import {
  defineCommandPaletteResource,
  defineExtension,
  defineResourceKind,
  l10n,
  packageAsset,
} from "@pstdio/sdk/extensions";
import {
  findMergedPrs,
  importCi,
  importPr,
  readCi,
  readPrs,
  resolveOpening,
  resolvePrs,
  resolveRuns,
  targetFor,
} from "./src/commands";
import { github } from "./src/connection";
import { pullRequestsChanged, runsChanged } from "./src/events";
import { type GithubIdentity, parsePullRequest, parseRun, pullRequestResource, runResource } from "./src/identity";
import { link } from "./src/link";
import { list } from "./src/list";
import { readStatuses } from "./src/status";

const pullRequest = defineResourceKind({
  id: "pull-request",
  label: l10n("resource.pullRequest", "Pull request"),
  icon: "git-pull-request",
  resolveMany: resolvePrs.ref,
});
const ciRun = defineResourceKind({
  id: "ci-run",
  label: l10n("resource.run", "CI run"),
  icon: "workflow",
  resolveMany: resolveRuns.ref,
});
const discovery = (id: "pull-requests" | "ci-runs") => {
  const prs = id === "pull-requests";
  const parse = prs ? parsePullRequest : parseRun;
  const resource = prs ? pullRequestResource : runResource;
  return defineCommandPaletteResource({
    id,
    title: prs ? l10n("search.pullRequests", "GitHub pull requests") : l10n("search.runs", "GitHub CI runs"),
    resourceKind: prs ? pullRequest.ref : ciRun.ref,
    refreshEvents: [prs ? pullRequestsChanged : runsChanged],
    async query(ctx, input) {
      const query = input.query?.trim().toLowerCase() ?? "";
      const url = parse(query);
      const terms = query.split(/\s+/);
      const identities = url ? [url] : await ctx.storage.collection<GithubIdentity>(id).list();
      const matches = [];
      for (const identity of identities) {
        if (matches.length >= Math.min(input.limit ?? 50, 50)) break;
        const parsed = parse(identity.id);
        if (!parsed) continue;
        const ref = resource(parsed, ctx.projectId);
        const searchText = `${ref.label} ${ref.id}`.toLowerCase();
        if (!url && !terms.every((term) => searchText.includes(term))) continue;
        matches.push(ref);
      }
      // Resolve only the matching page. Keep the saved label independent of the current status.
      const statuses = await readStatuses(ctx, matches);
      const items = matches.map((ref) => {
        const indicator = statuses.get(ref.id)?.indicator;
        return {
          id: ref.id,
          label: ref.label,
          icon: ref.icon,
          indicator: indicator ?? { icon: ref.icon },
          description: indicator?.label,
          target: targetFor(ref),
        };
      });
      return { items };
    },
  });
};
export default defineExtension({
  defaultLocale: "en",
  connections: [github],
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  commands: [findMergedPrs, importPr, readPrs, resolvePrs, importCi, readCi, resolveRuns, list, link, resolveOpening],
  resourceKinds: [pullRequest, ciRun],
  commandPaletteResources: [discovery("pull-requests"), discovery("ci-runs")],
});
