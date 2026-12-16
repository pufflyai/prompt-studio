import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { ReferenceSearch } from "@pstdio/ui";
import type { ChatLinkHandler } from "@pstdio/ui/chat-ui";
import { parseResourceLink } from "pstdio-api-contracts";
import { useState } from "react";
import type { WorkbenchCore, WorkbenchModuleContext } from "../../model";
import { workbenchText } from "../../model/shared/localization";
import { linkReferences, prepareReferences, referenceOccurrences } from "./message-references";
import type { WorkbenchResourceLinksOptions } from "./resource-links-module";
import type { ResourceLinksService } from "./resource-links-types";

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

const draftSelections = new WeakMap<object, Map<string, ResourceRef>>();
const createReferences = (
  workbench: WorkbenchCore,
  service: ResourceLinksService,
  source: ResourceRef,
  draft?: object,
) => {
  const projectId = source.projectId!;
  const selected = (draft && draftSelections.get(draft)) ?? new Map<string, ResourceRef>();
  if (draft) draftSelections.set(draft, selected);
  const prune = (text: string) => {
    if (!selected.size) return;
    const names = new Set(referenceOccurrences(text).map(({ key }) => key));
    for (const name of selected.keys()) if (!names.has(name)) selected.delete(name);
  };
  const search: ReferenceSearch = async (query, signal) => {
    const candidates = await service.search(query, signal);
    const matches = candidates.filter(
      ({ resource }) => resource.projectId === projectId && resourceKey(source) !== resourceKey(resource),
    );
    if (matches.filter(({ resource }) => resource.shorthand?.toLowerCase() === query.toLowerCase()).length === 1)
      return [];
    return matches.slice(0, 20).map(({ resource }) => {
      const title = resource.label ?? resource.shorthand ?? resource.id;
      const shorthand = resource.shorthand;
      const label = shorthand && !title.startsWith(shorthand) ? `${shorthand} · ${title}` : title;
      return {
        id: resourceKey(resource),
        label,
        description: resource.type,
        select(prefix) {
          const prior = referenceOccurrences(prefix);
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
          selected.set(`${normalized}:${ordinal}`, resource);
          return `#${name}`;
        },
      };
    });
  };
  const prepare = (text: string) => {
    prune(text);
    return prepareReferences(text, service.search, new Map(selected));
  };
  const posted = (targets: ResourceRef[], sessionId?: string) => {
    for (const [name, ref] of selected) if (targets.includes(ref)) selected.delete(name);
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
    draftSelections.set(draft, selected);
  };
  return { search, prepare, posted, linkHandler, prune, moveTo };
};
export type ComposerReferences = ReturnType<typeof createReferences>;
export const useComposerReferences = (workbench?: WorkbenchCore, resource?: ResourceRef, draft?: object) => {
  const options = workbench && providers.get(workbench.resources.store);
  const source =
    resource &&
    options?.canonicalize(
      resource.type === "session-draft"
        ? { ...resource, type: "project", id: resource.projectId ?? resource.id }
        : resource,
    );

  const key = resourceKey(source);
  const [current, setCurrent] = useState<{
    key: string | undefined;
    draft?: object;
    options?: WorkbenchResourceLinksOptions;
    value?: ComposerReferences;
  }>({ key: undefined });
  if (current.key !== key || current.options !== options || current.draft !== draft) {
    const next = {
      key,
      options,
      draft,
      value:
        workbench && source && options
          ? createReferences(workbench, options.createService(source), source, draft)
          : undefined,
    };
    setCurrent(next);
    return next.value;
  }
  return current.value;
};
