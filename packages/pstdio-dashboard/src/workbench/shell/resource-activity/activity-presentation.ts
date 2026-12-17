import type { ResourceActivityEntry } from "@pstdio/sdk/extensions";
import {
  getWorkbenchLocalization,
  workbenchNavigationName,
  workbenchText,
} from "@/workbench/model/shared/localization";

type SessionEntry = Pick<ResourceActivityEntry, "sessionId">;
export const discussionSession = (entry: SessionEntry, root?: SessionEntry) => entry.sessionId ?? root?.sessionId;

const valueText = (value: unknown) => {
  if (value === null || value === undefined) return workbenchText("none");
  return typeof value === "string" ? value : JSON.stringify(value);
};
export const activityChangeSummary = (entry: Pick<ResourceActivityEntry, "body" | "changes">) =>
  entry.changes?.length
    ? entry.changes
        .map((change) => {
          if (change.field === "archived")
            return workbenchText(change.after ? "archivedThisResource" : "unarchivedThisResource");
          return workbenchText("changedFieldTo", {
            field: workbenchNavigationName(change.label ?? change.field),
            value: change.afterLabel ?? valueText(change.after),
          });
        })
        .join("; ")
    : entry.body;

const activityActorName = (entry: ResourceActivityEntry) => {
  if (entry.author.type !== "system" || entry.author.name !== entry.author.extensionId) return entry.author.name;
  const name =
    entry.author.name
      .split(".")
      .at(-1)
      ?.replace(/^pstdio-/, "") ?? workbenchText("system");
  return name.charAt(0).toUpperCase() + name.slice(1).replaceAll("-", " ");
};
export const activityActor = (entry: ResourceActivityEntry) => ({ name: activityActorName(entry) });
export const activityTime = (createdAt: string, now = Date.now()) => {
  const seconds = Math.max(0, (now - Date.parse(createdAt)) / 1000);
  if (seconds < 60) return workbenchText("justNow");
  for (const [unit, divisor] of [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ] as const) {
    if (seconds >= divisor)
      return new Intl.RelativeTimeFormat(getWorkbenchLocalization().resolvedLanguage, {
        numeric: "auto",
        style: "short",
      }).format(-Math.floor(seconds / divisor), unit);
  }
  return workbenchText("justNow");
};
