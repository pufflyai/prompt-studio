import { defaultPageResourceCodec, type ResourceRef } from "@pstdio/sdk/extensions";
import type { ReferencePick } from "@pstdio/ui";
import { parseResourceLink } from "pstdio-api-contracts";
import type { WorkbenchCore } from "../../model";
import { referenceOccurrences } from "./message-references";

export interface BadgeDraft {
  selected: Map<string, ResourceRef>;
  counts: Map<string, number>;
  text?: string;
  inserted?: string;
  pasteOffset?: number;
}

export const createComposerBadges = (
  workbench: WorkbenchCore,
  projectId: string,
  markdown: boolean,
  state: BadgeDraft,
) => {
  const { selected } = state;
  const picks = (text: string) => {
    if (!selected.size) return [];
    return referenceOccurrences(text, markdown).flatMap(({ key, hashOffset, label }) => {
      const resource = selected.get(key);
      if (!resource) return [];
      const kind = workbench.resources.getKind(resource.type, resource.extensionId);
      return [
        {
          offset: hashOffset,
          text: `#${label}`,
          target: defaultPageResourceCodec.toUri(resource),
          icon: resource.icon ?? kind?.icon,
          label: resource.label,
        },
      ];
    });
  };

  // A deleted pick may reappear through Undo. Only bind actual badges at
  // mention boundaries, never a typed duplicate or a target from another project.
  const syncBadges = (text: string, badges: ReferencePick[]) => {
    if (!badges.length && !selected.size) return;
    state.text = text;
    state.inserted = undefined;
    state.pasteOffset = undefined;
    state.counts.clear();
    const byOffset = new Map(badges.map((badge) => [badge.offset, badge]));
    selected.clear();
    if (!badges.length) return;
    for (const { key, name, hashOffset, label } of referenceOccurrences(text, markdown)) {
      state.counts.set(name, (state.counts.get(name) ?? 0) + 1);
      const badge = byOffset.get(hashOffset);
      if (!badge?.target || badge.text !== `#${label}`) continue;
      const resource = parseResourceLink(badge.target);
      if (resource?.extensionId && resource.projectId === projectId)
        selected.set(key, { ...resource, icon: badge.icon, label: badge.label });
    }
  };
  // A failed send prepends the original message to any new typing. Restore
  // both sets of picks before the session publishes or saves the combined draft.
  const capturePicks = (text: string) => {
    const submitted = picks(text);
    return (current: string, returned: string) => {
      const shift = returned.length - current.length;
      const newer = state.text === current ? picks(current) : [];
      syncBadges(returned, [...submitted, ...newer.map((pick) => ({ ...pick, offset: shift + pick.offset }))]);
      return () => syncBadges(current, newer);
    };
  };
  return { picks, syncBadges, capturePicks };
};
