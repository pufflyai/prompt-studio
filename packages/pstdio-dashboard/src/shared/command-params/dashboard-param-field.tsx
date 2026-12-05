import type { WorkbenchCore } from "../../workbench/model";
import type { CommandParamFieldProps } from "../../workbench/shell/command-palette/command-params-dialog";
import { HarnessParamField } from "./harness-param-field";
import { ResourceParamField } from "./resource-param-field";
import { TemplateParamField } from "./template-param-field";
import { WorkspaceParamField } from "./workspace-param-field";

// Maps the host-specific param types the workbench cannot render to dashboard
// selectors backed by project data. Other types fall back to the built-in field.
export const createDashboardParamFieldRenderer = (workbench: WorkbenchCore) => (props: CommandParamFieldProps) => {
  if (props.entry.type === "harness") return <HarnessParamField workbench={workbench} {...props} />;
  if (props.entry.type === "resource") return <ResourceParamField workbench={workbench} {...props} />;
  if (props.entry.type === "template") return <TemplateParamField workbench={workbench} {...props} />;
  if (props.entry.type === "workspace") return <WorkspaceParamField workbench={workbench} {...props} />;
  return undefined;
};
