import type { RendererCallback } from "./context";
import type { ControlGroup, ControlParam, ControlValue, ControlValueMap } from "./control-declarations";
import type { RendererContributionBase } from "./renderer-base";
import type { RendererContext, ResourceRef } from "./resources";
import type { ViewToolbarAction } from "./view-toolbar-action";

export type ControlsResourceRef = ResourceRef;

export interface ControlsQueryParams {
  /** Current Settings display language for dynamic field labels and descriptions. */
  locale?: string;
  /** The settings host supports credential inputs and a validation pass before saving. */
  supportsCredentialFields?: boolean;
  renderer: RendererContext;
}

// Serializable control declarations returned by the query command. `params` and
// `groups` mirror @pstdio/ui ParamEditor's shapes but stay JSON-safe on the wire.
export interface ControlsQueryResult {
  params?: ControlParam[];
  groups?: ControlGroup[];
  values?: ControlValueMap;
  /** When supplied, show only these declared actions. Pre-fill a dialog for each returned group. */
  actionBindings?: { id: string; groupId?: string; params?: Record<string, unknown> }[];
  readOnly?: boolean;
  /** Requested process environment names and labels for host-managed inputs.
   * Return only when supportsCredentialFields is true. Handle validateOnly on apply. */
  credentialFields?: Record<string, string>;
}

export interface ControlsUpdateValueInput {
  renderer: RendererContext;
  controlId: string;
  value: ControlValue;
  values: ControlValueMap;
}

export interface ControlsApplyInput {
  /** Validate values without writing before the host saves credentials. */
  validateOnly?: boolean;
  renderer: RendererContext;
  values: ControlValueMap;
}

export interface ControlsResetInput {
  renderer: RendererContext;
  controlIds?: string[];
}

/** A native controls view. Its query supplies serializable fields and their current values. */
export interface ControlsRendererContribution extends RendererContributionBase {
  /** Explicit command buttons. These never receive credential drafts. */
  toolbarActions?: ViewToolbarAction[];
  query: RendererCallback<ControlsQueryParams, ControlsQueryResult>;
  onValueChange?: RendererCallback<ControlsUpdateValueInput, unknown>;
  onApply?: RendererCallback<ControlsApplyInput, unknown>;
  onReset?: RendererCallback<ControlsResetInput, unknown>;
  defaultValues?: ControlValueMap;
  /** `compact` shows more controls at once, for a tool's properties beside its canvas. */
  density?: "compact";
}
