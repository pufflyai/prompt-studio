import { workbenchText } from "@/workbench/model/shared/localization";
import {
  type ResourceBrowseEntry,
  type ResourceRef,
  resourcePickerLimit,
  type WorkbenchCompositionAddablePanel,
  type WorkbenchCore,
  type WorkbenchResourceSearchRequest,
} from "../../model";

export interface OpenResourceChoice {
  kind: string;
  label: string;
  icon?: string;
  open(): void;
}

// The palette lists synchronously, so each query's provider results are cached and announced when they arrive.
const createResourceSearch = (
  workbench: WorkbenchCore,
  kind: string,
  label: string,
  placeholder: string,
  open: (resource: ResourceRef) => Promise<void>,
): WorkbenchResourceSearchRequest => {
  const results = new Map<string, ResourceBrowseEntry[]>();
  const listeners = new Set<() => void>();
  const load = async (query: string) => {
    const groups = await workbench.commandPaletteResources.queryProviders({
      query,
      limit: resourcePickerLimit,
      resourceType: kind,
    });
    results.set(
      query,
      groups.flatMap((group) =>
        group.results.flatMap((result) => {
          const target = result.resource;
          if (!target) return [];
          const resource = { ...target, label: result.label };
          return [
            {
              resource,
              searchText: [query, result.label, ...(result.keywords ?? [])].join(" "),
              description: result.description,
              activate: () => open(target),
            },
          ];
        }),
      ),
    );
    for (const listener of listeners) listener();
  };
  return {
    label,
    placeholder,
    list(query) {
      const cached = results.get(query);
      if (cached) return cached;
      results.set(query, []);
      void load(query);
      return [];
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

// Panels that show many resources of a kind can also show an existing one, so the empty panel offers
// "Open <kind>" beside the panel's own action when a search provider lists that kind.
export const listOpenResourceChoices = (
  workbench: WorkbenchCore,
  panels: readonly WorkbenchCompositionAddablePanel[],
) => {
  const searchable = new Set(
    workbench.commandPaletteResources.listProviders().map((provider) => provider.resourceKind),
  );
  // A panel card may already be the way to open this kind, such as a terminal panel titled "Open terminal".
  const titles = new Set(panels.map((panel) => panel.contribution.title.toLowerCase()));
  const choices = new Map<string, OpenResourceChoice>();
  for (const panel of panels) {
    const open = panel.openResource;
    if (!open) continue;
    for (const kind of panel.contribution.resourceKinds ?? []) {
      const registered = workbench.resources.getKind(kind);
      if (choices.has(kind) || !registered || !searchable.has(kind)) continue;
      const name = registered.label.toLowerCase();
      const label = workbenchText("openNamed", { name });
      if (titles.has(label.toLowerCase()) || titles.has(workbenchText("openNamed", { name, lng: "en" }).toLowerCase()))
        continue;
      choices.set(kind, {
        kind,
        label,
        icon: registered.icon,
        open: () =>
          workbench.commandPalette.open({
            resourceSearch: createResourceSearch(workbench, kind, label, workbenchText("searchResources"), open),
          }),
      });
    }
  }
  return [...choices.values()];
};
