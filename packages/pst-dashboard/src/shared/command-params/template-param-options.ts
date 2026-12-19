import type { ProjectTemplateAsset } from "@/modules/settings/data/template-provider-api";
import type { CommandParamEntry } from "@/workbench/public/react";

export const buildTemplateParamOptions = (
  templates: ProjectTemplateAsset[],
  entry: Pick<CommandParamEntry, "templateType">,
) =>
  templates
    .filter((template) => !entry.templateType || template.templateType === entry.templateType)
    .map((template) => ({ label: template.title, value: template.name }));
