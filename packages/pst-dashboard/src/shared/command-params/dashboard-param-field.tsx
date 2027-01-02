import { HStack } from "@chakra-ui/react";
import { IconColorPicker } from "@pstdio/ui";
import { ParamEditorLabel } from "@pstdio/ui/param-editor";
import type { WorkbenchCore } from "@/workbench/public/index";
import type { CommandParamFieldProps } from "@/workbench/public/react";
import { HarnessParamField } from "./harness-param-field";
import { parseParamRecord, serializeParamRecord } from "./param-field-shared";
import { ResourceParamField } from "./resource-param-field";
import { TemplateParamField } from "./template-param-field";
import { WorkspaceParamField } from "./workspace-param-field";

// Maps the host-specific param types the workbench cannot render to dashboard
// selectors backed by project data. Other types fall back to the built-in field.
export const createDashboardParamFieldRenderer = (workbench: WorkbenchCore) => (props: CommandParamFieldProps) => {
  if (props.entry.type === "json" && props.entry.metadata?.presentation === "icon-color") {
    const value = parseParamRecord(props.value);
    const color = typeof value.color === "string" ? value.color : "blue";
    const icon = typeof value.icon === "string" ? value.icon : "bookmark";
    return (
      <HStack px="sm" py="xs" justify="space-between">
        <ParamEditorLabel name={props.entry.label} description={props.entry.description} />
        <IconColorPicker
          disabled={props.disabled}
          color={color}
          icon={icon}
          onColorChange={(next) => props.onChange(serializeParamRecord({ icon, color: next }))}
          onIconChange={(next) => props.onChange(serializeParamRecord({ color, icon: next ?? "circle" }))}
        />
      </HStack>
    );
  }
  if (props.entry.type === "harness") return <HarnessParamField workbench={workbench} {...props} />;
  if (props.entry.type === "resource") return <ResourceParamField workbench={workbench} {...props} />;
  if (props.entry.type === "template") return <TemplateParamField workbench={workbench} {...props} />;
  if (props.entry.type === "workspace") return <WorkspaceParamField workbench={workbench} {...props} />;
  return undefined;
};
