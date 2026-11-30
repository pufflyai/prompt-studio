import type {
  ResourceBrowseEntry,
  ResourceRef,
  WorkbenchCompositionAddablePanel,
  WorkbenchCore,
  WorkbenchPanelRegion,
  WorkbenchResourceSearchRequest,
} from "../../core";
import { openPanelWidget } from "./panel-widget-open";

export interface OpenResourceChoice {
  kind: string;
  label: string;
  icon?: string;
  open(): void;
}

const searchLimit = 50;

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
      limit: searchLimit,
      resourceType: kind,
    });
    results.set(
      query,
      groups.flatMap((group) =>
        group.results.flatMap((result) => {
          if (!result.resource) return [];
          const resource = { ...result.resource, label: result.resource.label ?? result.label };
          return [{ resource, description: result.description, activate: () => open(resource) }];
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
  region: WorkbenchPanelRegion,
  panels: readonly WorkbenchCompositionAddablePanel[],
) => {
  const searchable = new Set(
    workbench.commandPaletteResources.listProviders().map((provider) => provider.resourceKind),
  );
  // A panel card may already be the way to open this kind, such as a terminal panel titled "Open terminal".
  const titles = new Set(panels.map((panel) => panel.contribution.title.toLowerCase()));
  const choices = new Map<string, OpenResourceChoice>();
  for (const panel of panels) {
    // A panel opened by its own command decides what it shows, so it cannot be bound to a chosen resource.
    if (panel.contribution.openCommand) continue;
    for (const kind of panel.contribution.resourceKinds ?? []) {
      const registered = workbench.resources.getKind(kind);
      if (choices.has(kind) || !registered || !searchable.has(kind)) continue;
      const name = registered.label.toLowerCase();
      const label = `Open ${name}`;
      if (titles.has(label.toLowerCase())) continue;
      // Without the panel's own creation action, the widget opens bound to the chosen resource.
      const open = (resource: ResourceRef) =>
        openPanelWidget({ workbench, widget: panel.contribution, region, resource, pinned: panel.pinned });
      choices.set(kind, {
        kind,
        label,
        icon: registered.icon,
        open: () =>
          workbench.commandPalette.open({
            resourceSearch: createResourceSearch(workbench, kind, label, `Search ${name}s`, open),
          }),
      });
    }
  }
  return [...choices.values()];
};
