import "@ui-sdk/core/web.css";
import type { ExtensionWorkspaceProvider } from "@pstdio/sdk/extensions";
import { DialogFormFooter, handleDialogAcceptShortcut, ScrollArea } from "@pstdio/ui";
import {
  buildCommandParamInitialValues,
  type CommandParamValue,
  normalizeCommandParamValues,
  useCommandOptions,
} from "@pstdio/ui/command-form";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkspaceProviderFields } from "./provider-fields";
import { workspaceProviderParamSchema } from "./provider-schema";
import "./workspace-action.css";
export type ExecuteOptions = (
  commandId: string,
  params: Record<string, unknown>,
  signal?: AbortSignal,
) => Promise<unknown>;
export const ProviderForm = ({
  providers,
  executeOptions,
  submit,
  busy,
  onCancel,
}: {
  providers: ExtensionWorkspaceProvider[];
  executeOptions: ExecuteOptions;
  submit: (providerId: string, params: Record<string, unknown>) => Promise<void>;
  busy: boolean;
  onCancel: () => void;
}) => {
  const [selected, setSelected] = useState(providers[0]?.id);
  const provider = providers.find((item) => item.id === selected) ?? providers[0];
  if (!provider) return <p>Attach a project folder or enable a workspace provider in settings.</p>;
  return (
    <ProviderParams
      key={provider.id}
      providers={providers}
      provider={provider}
      onProviderChange={setSelected}
      executeOptions={executeOptions}
      submit={submit}
      busy={busy}
      onCancel={onCancel}
    />
  );
};
const ProviderParams = ({
  providers,
  provider,
  onProviderChange,
  executeOptions,
  submit,
  busy,
  onCancel,
}: {
  providers: ExtensionWorkspaceProvider[];
  provider: ExtensionWorkspaceProvider;
  onProviderChange: (id: string) => void;
  executeOptions: ExecuteOptions;
  submit: (id: string, params: Record<string, unknown>) => Promise<void>;
  busy: boolean;
  onCancel: () => void;
}) => {
  const schema = workspaceProviderParamSchema(provider);
  const [values, setValues] = useState<Record<string, CommandParamValue>>(() => buildCommandParamInitialValues(schema));
  const [error, setError] = useState("");
  const setValue = (key: string, value: CommandParamValue) => setValues((current) => ({ ...current, [key]: value }));
  const options = useCommandOptions(schema, values, executeOptions, setValue);
  let validation = Object.values(options.validate(values))[0];
  if (!validation)
    try {
      normalizeCommandParamValues(schema, values);
    } catch (error) {
      validation = String(error);
    }
  const create = () =>
    submit(provider.id, normalizeCommandParamValues(schema, values)).catch((error) => setError(String(error)));
  return (
    <div
      className="pstdio-workspace-provider-form"
      onKeyDownCapture={(event) => handleDialogAcceptShortcut(event, () => void create(), !busy && !validation)}
    >
      <ScrollArea
        style={{ flex: 1, minHeight: 0 }}
        contentProps={{ style: { padding: "var(--pstdio-space-md) var(--pstdio-space-sm)" } }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
          <WorkspaceProviderFields
            typeLabel="Workspace type"
            providers={providers}
            provider={provider}
            values={values}
            disabled={busy}
            optionStates={options.states}
            onRetryOptions={options.retry}
            onProviderChange={onProviderChange}
            onValueChange={setValue}
          />
          {error && (
            <p role="alert" style={{ margin: 0, color: "var(--pstdio-fg-error)" }}>
              {error}
            </p>
          )}
        </div>
      </ScrollArea>
      <DialogFormFooter>
        <div style={{ display: "flex", alignItems: "center", gap: "calc(var(--ui-spacing) * 2)" }}>
          <Button data-size="sm" data-variant="ghost" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            data-size="sm"
            data-variant="solid"
            aria-busy={busy || undefined}
            disabled={busy || Boolean(validation)}
            onClick={create}
          >
            Create workspace
          </Button>
        </div>
      </DialogFormFooter>
    </div>
  );
};
