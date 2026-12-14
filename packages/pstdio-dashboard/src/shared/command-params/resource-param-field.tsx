import { ParamEditorRow, type SelectionParam } from "@pstdio/ui/param-editor";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import type { WorkbenchCore } from "@/workbench/public/index";
import { type CommandParamFieldProps, commandParamName, useWorkbenchStore } from "@/workbench/public/react";
import { buildResourceParamOptions, type ResourceParamOption } from "./resource-param-options";

interface ResourceParamFieldProps extends CommandParamFieldProps {
  workbench: WorkbenchCore;
}

const selectedOptionId = (options: ResourceParamOption[], value: CommandParamFieldProps["value"]) => {
  if (typeof value !== "string" || value.length === 0) return "";
  try {
    const selected = JSON.parse(value) as { type?: unknown; id?: unknown };
    return (
      options.find((option) => {
        const resource = JSON.parse(option.value) as { type: string; id: string };
        return resource.type === selected.type && resource.id === selected.id;
      })?.id ?? ""
    );
  } catch {
    return "";
  }
};

export const ResourceParamField = (props: ResourceParamFieldProps) => {
  const { entry, value, disabled, onChange, workbench } = props;
  useWorkbenchStore(workbench.resources.store, (state) => state.providers);
  const projectId = useWorkbenchStore(workbench.context.store, (state) => {
    const selected = state.values[dashboardSelectedProjectIdContextKey];
    return typeof selected === "string" ? selected : undefined;
  });
  useCollectionSelection({ tables: !entry.resourceType || entry.resourceType === "project" ? ["projects"] : [] });
  const tables = (["sessions", "workspaces", "files"] as const).filter(
    (table) => !entry.resourceType || table === `${entry.resourceType}s`,
  );
  useCollectionSelection({ tables, projectId });
  const resources = workbench.resources.listResources("");
  const options = buildResourceParamOptions(resources, entry.resourceType);
  const includesProjects =
    entry.resourceType === "project" ||
    (!entry.resourceType && resources.some(({ resource }) => resource.type === "project"));
  const resourceParam: SelectionParam = {
    id: entry.key,
    name: commandParamName(entry),
    description: entry.description,
    type: "selection",
    defaultValue: selectedOptionId(options, value),
    options: options.map((option) => ({
      id: option.id,
      name: option.name,
      description: option.description,
      icon: option.icon,
    })),
    clearable: !entry.required,
    placeholder: `Select ${entry.label.toLowerCase()}`,
    searchable: includesProjects || options.length > 5,
    searchPlaceholder: `Search ${entry.label.toLowerCase()}…`,
    emptyText: `No ${entry.label.toLowerCase()} available`,
    disabled: disabled || options.length === 0,
  };

  return (
    <ParamEditorRow
      param={resourceParam}
      onChange={(_id, next) => {
        if (typeof next !== "string") return;
        onChange(options.find((option) => option.id === next)?.value ?? "");
      }}
    />
  );
};
