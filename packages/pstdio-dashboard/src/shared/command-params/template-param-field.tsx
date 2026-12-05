import { ParamEditorRow, type SelectionParam } from "@pstdio/ui/param-editor";
import { useQuery } from "@tanstack/react-query";
import { getProjectTemplateAssets, projectTemplateAssetsQueryKey } from "@/modules/settings/data/template-provider-api";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import type { WorkbenchCore } from "../../workbench/model";
import { commandParamName } from "../../workbench/shell/command-palette/command-param-descriptors";
import type { CommandParamFieldProps } from "../../workbench/shell/command-palette/command-params-dialog";
import { buildTemplateParamOptions } from "./template-param-options";

interface TemplateParamFieldProps extends CommandParamFieldProps {
  workbench: WorkbenchCore;
}

const getStringValue = (value: CommandParamFieldProps["value"]) => (typeof value === "string" ? value : "");

export const TemplateParamField = (props: TemplateParamFieldProps) => {
  const { entry, value, disabled, onChange, workbench } = props;
  const projectId = getDashboardSelectedProjectId(workbench);
  const selectedValue = getStringValue(value);
  const { data: templates = [], isLoading } = useQuery({
    queryKey: projectTemplateAssetsQueryKey(projectId),
    queryFn: () => (projectId ? getProjectTemplateAssets(projectId) : Promise.resolve([])),
    enabled: Boolean(projectId),
  });
  const options = buildTemplateParamOptions(templates, entry);

  const templateParam: SelectionParam = {
    id: entry.key,
    name: commandParamName(entry),
    description: entry.description,
    type: "selection",
    defaultValue: selectedValue,
    options: options.map((option) => ({ id: option.value, name: option.label, icon: "FileText" })),
    clearable: !entry.required,
    placeholder: isLoading ? "Loading templates…" : "No template",
    searchable: options.length > 5,
    searchPlaceholder: "Search templates…",
    emptyText: "No templates available",
    disabled: disabled || isLoading,
  };

  return <ParamEditorRow param={templateParam} onChange={(_id, next) => typeof next === "string" && onChange(next)} />;
};
