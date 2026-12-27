import { defineCommand, type NavigationTarget, type TreeNode, workbenchPanels } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { treePresentation } from "../presentations";
import { isNewPost, type Run, type Thread } from "../schemas";
import { readSettings } from "../settings";
import { channelNames } from "../sites";
import { newest, pageRef, radarChanged, runLabel, runRef, runsOf, threadsOf } from "../store";
import { plural } from "../text";
import { sectionRef } from "./settings-menu";

export const radarTabTarget = (id: "radar" | "threads" | "runs" | "settings") => {
  const page = pageRef("radar");
  return {
    kind: "compound",
    targets: [
      { kind: "page", page, intent: "restore" },
      { kind: "panel", panel: { kind: "page-slot", page, id }, ...(id === "settings" && { resource: sectionRef() }) },
    ],
  } satisfies NavigationTarget;
};

const runIcon = (run: Run) => {
  if (run.status === "running") return { icon: "LoaderCircle", iconColor: "fg.info" };
  if (run.status === "failed") return { icon: "CircleX", iconColor: "fg.error" };
  if (run.skippedSites?.length) return { icon: "CircleAlert", iconColor: "fg.warning" };
  return { icon: "CircleCheck", iconColor: "fg.success" };
};
// Tree rows show no trailing text, so the tooltip on the status icon carries the run's result.
const runTooltip = (run: Run, threads: Thread[], names: Record<string, string>) => {
  if (run.status === "running") return "Running";
  if (run.status === "failed") return `Failed: ${run.failureReason ?? "unknown reason"}`;
  const found = threads.filter((thread) => thread.runId === run.id && !isNewPost(thread)).length;
  const skipped = run.skippedSites?.map((skip) => names[skip.site] ?? skip.site) ?? [];
  return [plural(found, "thread"), skipped.length ? `Skipped ${skipped.join(", ")}` : ""].filter(Boolean).join(" · ");
};
const runNode = (run: Run, threads: Thread[], names: Record<string, string>, projectId: string): TreeNode => {
  const resource = runRef(run);
  const digest: TreeNode = {
    id: `${run.id}:digest`,
    label: "Digest",
    icon: "FileText",
    target: { kind: "page", page: pageRef("run"), resource },
  };
  const session: TreeNode = {
    id: `${run.id}:session`,
    label: "Session",
    icon: "MessageCircle",
    target: {
      kind: "panel",
      panel: workbenchPanels.projectSession,
      resource: {
        type: "session",
        extensionId: "pstdio",
        projectId,
        id: run.sessionId,
        label: `Social radar ${resource.label}`,
      },
      open: "preview",
    },
  };
  return {
    id: run.id,
    label: runLabel(run),
    ...runIcon(run),
    iconTooltip: runTooltip(run, threads, names),
    resource,
    target: { kind: "page", page: pageRef("run"), resource },
    children: run.sessionId ? [session, digest] : [digest],
  };
};

export const openSettings = defineCommand({
  id: "open-settings",
  title: "Settings",
  run: (ctx) => ctx.navigation.open(radarTabTarget("settings")),
});

export const runsView = defineComponentView({
  id: "runs",
  title: "Runs",
  icon: "history",
  presentation: treePresentation,
  source: {
    refreshEvents: [radarChanged],
    async body(ctx) {
      const runs = newest(await runsOf(ctx).list(), (run) => run.startedAt).slice(0, 14);
      const threads = await threadsOf(ctx).list();
      const names = channelNames((await readSettings(ctx.settings)).channels);
      return [
        {
          id: "runs",
          collapsible: false,
          emptyState: { title: "No runs yet", description: "Start a research session, or wait for the 07:00 run." },
          nodes: runs.map((run) => runNode(run, threads, names, ctx.projectId)),
        },
      ];
    },
  },
});
