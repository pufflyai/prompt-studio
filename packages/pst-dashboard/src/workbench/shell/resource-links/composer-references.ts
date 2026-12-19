import { defaultPageResourceCodec, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { ReferenceSearch } from "@pstdio/ui";
import type { ChatLinkHandler } from "@pstdio/ui/chat-ui";
import { parseResourceLink } from "pstdio-api-contracts";
import { createElement, useState } from "react";
import type { WorkbenchCore, WorkbenchModuleContext } from "../../model";
import { workbenchText } from "../../model/shared/localization";
import { WorkbenchResourcePaletteIcon } from "../command-palette/resource-palette";
import { type BadgeDraft, createComposerBadges } from "./composer-badges";
import { editableReferenceText, linkReferences, prepareReferences, referenceOccurrences } from "./message-references";
import type { WorkbenchResourceLinksOptions } from "./resource-links-module";
import type { ResourceLinkCandidate, ResourceLinksService } from "./resource-links-types";

const providers = new WeakMap<object, WorkbenchResourceLinksOptions>();
const retryCommand = "workbench.resources.retryReferences";

export const registerComposerReferences = (ctx: WorkbenchModuleContext, options: WorkbenchResourceLinksOptions) => {
  const key = ctx.resources.store;
  providers.set(key, options);
  const registration = ctx.commands.registerCommand(
    { id: retryCommand, label: workbenchText("retry") },
    {
      isVisible: () => false,
      execute: (args) => {
        if (typeof args !== "string") return;
        const retry = retries.get(key)?.get(args);
        if (!retry) return;
        ctx.notifications.dismiss(args);
        return retry();
      },
    },
  );
  retries.set(key, new Map());
  const listener = ctx.notifications.subscribe((event) => {
    if (event.type === "dismiss") retries.get(key)?.delete(event.id);
  });
  return {
    dispose() {
      providers.delete(key);
      retries.delete(key);
      listener.dispose();
      registration.dispose();
    },
  };
};
const retries = new WeakMap<object, Map<string, () => Promise<void>>>();

type DraftSelections = BadgeDraft & {
  markdown?: boolean;
};
const draftSelections = new WeakMap<object, DraftSelections>();

const insertSelection = (
  selected: Map<string, ResourceRef>,
  normalized: string,
  ordinal: number,
  resource: ResourceRef,
) => {
  // A picker insertion can precede other selections with the same label.
  // Move them together so gaps left by typed mentions stay unbound.
  const shifted = new Map<string, ResourceRef>();
  for (const [key, ref] of selected) {
    const [label, index] = key.split(":");
    if (label !== normalized || Number(index) < ordinal) continue;
    shifted.set(`${normalized}:${Number(index) + 1}`, ref);
    selected.delete(key);
  }
  for (const [key, ref] of shifted) selected.set(key, ref);
  selected.set(`${normalized}:${ordinal}`, resource);
};

// A typed or pasted duplicate can precede a picked alias. Remap the
// unchanged suffix by its new ordinals without binding the inserted literal.
const moveSuffix = (state: DraftSelections, text: string, counts: Map<string, number>) => {
  const prior = state.text;
  if (!prior || ![...counts].some(([name, count]) => count > (state.counts.get(name) ?? 0))) return;
  // Reserve the unchanged prefix first. An appended copy can also match the entire suffix.
  const length = Math.min(prior.length, text.length);
  let prefix = 0;
  while (prefix < (state.pasteOffset ?? length) && prefix < length && prior[prefix] === text[prefix]) prefix++;
  let same = 0;
  while (same < length - prefix && prior.at(-1 - same) === text.at(-1 - same)) same++;
  for (const { key, name, offset } of referenceOccurrences(prior, state.markdown).reverse()) {
    if (offset < prior.length - same) break;
    const target = state.selected.get(key);
    const delta = (counts.get(name) ?? 0) - (state.counts.get(name) ?? 0);
    if (!target || name === state.inserted || delta <= 0) continue;
    state.selected.delete(key);
    state.selected.set(`${name}:${Number(key.split(":")[1]) + delta}`, target);
  }
};

// A deletion can make the same label match either end of the old text.
// Retain a pick only outside every possible single-edit boundary.
const survivingPicks = (state: DraftSelections, text: string, next: Map<string, number>) => {
  const prior = state.text;
  const kept = new Map<string, ResourceRef>();
  if (!prior || ![...state.counts].some(([name, count]) => (next.get(name) ?? 0) < count)) return kept;
  const length = Math.min(prior.length, text.length);
  let prefix = 0,
    suffix = 0;
  while (prefix < length && prior[prefix] === text[prefix]) prefix++;
  while (suffix < length && prior.at(-suffix - 1) === text.at(-suffix - 1)) suffix++;
  const occurrences = new Map(referenceOccurrences(text, state.markdown).map((item) => [item.offset, item]));
  for (const item of referenceOccurrences(prior, state.markdown)) {
    const resource = state.selected.get(item.key);
    if (!resource || (next.get(item.name) ?? 0) >= (state.counts.get(item.name) ?? 0)) continue;
    const before = item.offset + item.name.length + 1 <= Math.min(prefix, length - suffix);
    const after = item.offset >= prior.length - Math.min(suffix, length - prefix);
    if (!before && !after) continue;
    const current = occurrences.get(before ? item.offset : item.offset + text.length - prior.length);
    if (current?.name === item.name) kept.set(current.key, resource);
  }
  return kept;
};

const pruneSelections = (state: DraftSelections, text: string) => {
  const { selected, counts } = state;
  if (!selected.size || (state.text === text && !state.inserted && state.counts.size)) return;
  const next = new Map<string, number>();
  for (const { name } of referenceOccurrences(text, state.markdown)) next.set(name, (next.get(name) ?? 0) + 1);
  const kept = survivingPicks(state, text, next);
  moveSuffix(state, text, next);
  state.text = text;
  state.pasteOffset = undefined;
  state.inserted = undefined;
  // Rebuild decreased counts only from unambiguous survivors.
  for (const key of selected.keys()) {
    const [name, ordinal] = key.split(":");
    const count = next.get(name!) ?? 0;
    if (Number(ordinal) >= count || count < (counts.get(name!) ?? 0)) selected.delete(key);
  }
  for (const [key, ref] of kept) selected.set(key, ref);
  state.counts = next;
};
// A restored label must not silently resolve to a different owner. Store
// canonical identities only, in the same local record as the unsent text.
export const savedReferenceSelections = (draft: object, text: string) => {
  const state = draftSelections.get(draft);
  if (!state?.selected.size || state.text !== text) return;
  return Object.fromEntries([...state.selected].map(([key, ref]) => [key, defaultPageResourceCodec.toUri(ref)]));
};

export const restoreReferenceSelections = (draft: object, text: string, projectId: string, stored: unknown) => {
  if (!stored || typeof stored !== "object") return;
  const selected = new Map<string, ResourceRef>();
  for (const { key } of referenceOccurrences(text)) {
    const uri = (stored as Record<string, unknown>)[key];
    const ref = typeof uri === "string" ? parseResourceLink(uri) : undefined;
    if (ref?.extensionId && ref.projectId === projectId) selected.set(key, ref);
  }
  if (!selected.size) return;
  const state = { selected, counts: new Map<string, number>() };
  pruneSelections(state, text);
  draftSelections.set(draft, state);
};

const createReferences = (
  workbench: WorkbenchCore,
  service: ResourceLinksService,
  source: ResourceRef,
  draft?: object,
  markdown = false,
) => {
  const projectId = source.projectId!;
  const state: DraftSelections = (draft && draftSelections.get(draft)) ?? { selected: new Map(), counts: new Map() };
  state.markdown = markdown;
  if (draft) draftSelections.set(draft, state);
  const beforePaste = (offset: number) => {
    if (state.selected.size) state.pasteOffset = offset;
  };
  const { selected } = state;
  const prune = (text: string) => pruneSelections(state, text);
  const recall = (prompt: string) => {
    const { text, selections } = editableReferenceText(prompt, projectId);
    selected.clear();
    state.counts.clear();
    state.text = text;
    for (const [key, uri] of Object.entries(selections)) {
      const resource = parseResourceLink(uri);
      if (resource) selected.set(key, resource);
    }
    prune(text);
    return text;
  };
  const badges = createComposerBadges(workbench, projectId, markdown, state);
  const search: ReferenceSearch = async (query, signal, page) => {
    const progress = page?.progress;
    const suggest = (candidates: ResourceLinkCandidate[]) => suggestions(query, candidates);
    const candidates = await service.search(
      query,
      signal,
      page && {
        cursors: page.cursors,
        next: page.next,
        progress: progress && ((partial) => progress(suggest(partial))),
      },
    );
    return suggest(candidates);
  };
  const suggestions = (query: string, candidates: ResourceLinkCandidate[]) => {
    const matches = candidates.filter(
      ({ resource }) => resource.projectId === projectId && resourceKey(source) !== resourceKey(resource),
    );
    const exact = matches.filter(({ resource }) => resource.shorthand?.toLowerCase() === query.toLowerCase());
    const suggestions = [...exact, ...matches.filter((match) => !exact.includes(match))];
    return suggestions.map(({ resource, group, description, indicator }) => {
      const kind = workbench.resources.getKind(resource.type, resource.extensionId);
      const title = resource.label ?? resource.shorthand ?? resource.id;
      const shorthand = resource.shorthand;
      const label = shorthand && !title.startsWith(shorthand) ? `${shorthand} · ${title}` : title;
      return {
        id: resourceKey(resource),
        target: defaultPageResourceCodec.toUri(resource),
        label,
        description: resource.type,
        group: group || kind?.label || resource.type,
        icon: resource.icon ?? kind?.icon,
        detail: description,
        rowIcon: createElement(WorkbenchResourcePaletteIcon, {
          icon: resource.icon ?? kind?.icon ?? "file-text",
          iconColor: resource.iconColor,
          iconLabel: resource.iconLabel,
          indicator,
        }),
        shorthand,
        select(prefix: string, query?: string) {
          const prior = referenceOccurrences(prefix, markdown);
          const base = shorthand ?? title.replace(/[^\p{L}\p{N}_-]+/gu, "-");
          let name = base;
          let i = 1;
          // Keep the owner's shorthand intact. A title-derived alias must not shadow a typed ticket.
          while (
            !shorthand &&
            prior.some(
              (item) =>
                item.name === name.toLowerCase() && resourceKey(selected.get(item.key)) !== resourceKey(resource),
            )
          )
            name = `${base}-${++i}`;
          const normalized = name.toLowerCase();
          const ordinal = prior.filter((item) => item.name === normalized).length;
          if (!selected.size) state.counts.clear();
          state.inserted = normalized;
          if (query?.toLowerCase() === `#${normalized}`) selected.set(`${normalized}:${ordinal}`, resource);
          else insertSelection(selected, normalized, ordinal, resource);
          return `#${name}`;
        },
      };
    });
  };
  const prepare = (text: string) => {
    prune(text);
    return prepareReferences(text, service.search, new Map(selected), markdown);
  };
  // Snapshot before the next comment starts. Each outbox item owns its
  // resolved payload so retries under the same key always send identical bytes.
  const captureActivity = (text: string) => {
    prune(text);
    const picks = new Map(selected);
    prune("");
    let prepared: ReturnType<typeof prepareReferences> | undefined;
    return () => (prepared ??= prepareReferences(text, service.search, picks, markdown));
  };
  const posted = (targets: ResourceRef[], sessionId?: string) => {
    if (!markdown) {
      for (const [name, ref] of selected) if (targets.includes(ref)) selected.delete(name);
    }
    if (!sessionId || !targets.length) return;
    const session = { type: "session", extensionId: "pstdio", projectId, id: sessionId };
    const link = async () => {
      try {
        await linkReferences(service, session, targets);
      } catch (error) {
        if (service.retirementSignal?.aborted) return;
        const id = crypto.randomUUID();
        retries.get(workbench.resources.store)?.set(id, link);
        workbench.notifications.show({
          id,
          level: "error",
          title: workbenchText("linkResource"),
          message: error instanceof Error ? error.message : String(error),
          actions: [{ commandId: retryCommand, title: workbenchText("retry"), args: id }],
        });
      }
    };
    void link();
  };
  const linkHandler: ChatLinkHandler = {
    resourceLinksOnly: true,
    resolveHref: () => null,
    async open({ source: uri }) {
      const ref = parseResourceLink(uri);
      if (!ref || ref.projectId !== projectId) return;
      try {
        const [candidate] = await service.resolve([ref]);
        if (!candidate?.open) throw new Error(workbenchText("resourcesReadFailed"));
        await candidate.open(undefined, source);
      } catch (error) {
        workbench.notifications.show({ level: "error", title: workbenchText("openResource"), message: String(error) });
      }
    },
  };
  const moveTo = (draft: object) => {
    draftSelections.set(draft, state);
  };
  const openReference = markdown ? undefined : (uri: string) => linkHandler.open({ source: uri, origin: "reference" });
  return {
    search,
    openReference,
    ...badges,
    prepare,
    captureActivity,
    posted,
    linkHandler,
    prune,
    beforePaste,
    moveTo,
    recall,
  };
};
export type ComposerReferences = ReturnType<typeof createReferences>;
export const useComposerReferences = (
  workbench?: WorkbenchCore,
  resource?: ResourceRef,
  draft?: object,
  markdown = false,
) => {
  const options = workbench && providers.get(workbench.resources.store);
  const source =
    resource &&
    options?.canonicalize(
      resource.type === "session-draft"
        ? { ...resource, type: "project", id: resource.projectId ?? resource.id }
        : resource,
    );

  const key = resourceKey(source);
  const create = () => ({
    key,
    options,
    markdown,
    draft,
    value:
      workbench && source && options
        ? createReferences(workbench, options.createService(source), source, draft, markdown)
        : undefined,
  });
  const [current, setCurrent] = useState(create);
  if (current.key !== key || current.options !== options || current.draft !== draft || current.markdown !== markdown) {
    const next = create();
    setCurrent(next);
    return next.value;
  }
  return current.value;
};
