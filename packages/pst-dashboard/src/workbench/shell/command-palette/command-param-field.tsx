import type { CommandParamFieldProps as FormFieldProps } from "@pstdio/ui/command-form";
import type { ReactNode } from "react";
import type { WorkbenchCommandExecutionContext } from "../../model";

export { CommandParamField } from "@pstdio/ui/command-form";

export interface CommandParamFieldProps extends FormFieldProps {
  commandId?: string;
  /** Host constraints for a native harness control. */
  harness?: {
    presentation?: "chat" | "settings";
    lockIdentity?: boolean;
    preserveSettings?: boolean;
    profileReferences?: boolean;
    settingsMode?: "overrides" | "resolved";
    requires?: "text-generation";
  };
  context?: WorkbenchCommandExecutionContext;
}

// Host renderers may supply resource selectors backed by workbench context.
export type CommandParamFieldRenderer = (props: CommandParamFieldProps) => ReactNode;
