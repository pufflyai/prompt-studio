import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import type { ControlsQueryResult, ControlValueMap } from "@pstdio/sdk/extensions";
import { resourceKey } from "@pstdio/sdk/extensions";
import { ActionErrorSlot, AlertMessage, ScrollArea, SettingsContentSkeleton } from "@pstdio/ui";
import {
  type InputGroup,
  type Param,
  ParamEditor,
  type ParamValue,
  resolveParamEditorValues,
} from "@pstdio/ui/param-editor";
import { controlValueSchema, controlValuesSchema } from "pstdio-api-contracts";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import {
  type RegisteredControlsRendererContribution,
  rendererReadKey,
  type WorkbenchCore,
  type WorkbenchPanelInstance,
} from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";
import { SettingsPageContext, useSettingsChanges } from "../../shell/settings/settings-page-context";
import { projectControlValues } from "../collection-operation-projection";
import { RendererReadNotice } from "../renderer-read-notice";
import { collectionReadIdentity, useCollectionOperations } from "../use-collection-operations";
import { usePageParams } from "../use-page-params";
import { useRendererRead } from "../use-renderer-read";
import { mergeControlDraft } from "./control-draft";
import { ControlsFooter, type ControlsFooterProps } from "./controls-footer";
import { HarnessControl } from "./harness-control";

interface WorkbenchControlsViewProps {
  workbench: WorkbenchCore;
  visible?: boolean;
  contribution: RegisteredControlsRendererContribution;
  placement: WorkbenchPanelInstance;
  renderParamField?: CommandParamFieldRenderer;
}
interface ControlsViewState {
  params: Param[];
  groups: InputGroup[];
  values: ControlValueMap;
  readOnly: boolean;
  loading: boolean;
  changed: Record<string, number>;
  error?: string;
}
const controlsValues = (defaults: ControlValueMap | undefined, result: ControlsQueryResult | undefined) =>
  controlValuesSchema.parse(
    resolveParamEditorValues(result?.params ?? [], result?.groups ?? [], { ...defaults, ...result?.values }),
  );
const isReadOnly = (state: ControlsViewState, contribution: RegisteredControlsRendererContribution) =>
  state.readOnly || (!contribution.updateValue && !contribution.apply);
const writeOptions = { refreshAfterHandlerFailure: true };
const initialState: ControlsViewState = {
  params: [],
  groups: [],
  values: {},
  changed: {},
  readOnly: false,
  loading: true,
};
const controlsLayout = (dialog: boolean) => ({
  height: dialog ? "auto" : "full",
  contentProps: dialog ? { px: "sm", py: "md" } : undefined,
});
export const WorkbenchControlsView = (props: WorkbenchControlsViewProps) => {
  const { contribution, placement } = props;
  return <WorkbenchControlsForm key={JSON.stringify([contribution.id, resourceKey(placement.resource)])} {...props} />;
};
// Only the host renders and submits credential inputs. Never put secrets into a
// renderer query, extension command, undo record or optimistic projection.
const useSettingsCredentials = (contribution: RegisteredControlsRendererContribution, pending: boolean) => {
  const page = useContext(SettingsPageContext);
  const Fields = page?.credentialFields;
  const { projectId, extensionId } = contribution.queryScope ?? {};
  const [draft, setDraft] = useState<{ save: () => Promise<void> }>();
  const [revision, setRevision] = useState(0);
  const reset = () => {
    setDraft(undefined);
    setRevision((n) => n + 1);
  };
  const fields =
    Fields && projectId && extensionId && contribution.apply && !contribution.updateValue ? (
      <Fields
        key={JSON.stringify([projectId, extensionId, revision])}
        projectId={projectId}
        extensionId={extensionId}
        disabled={pending}
        onDraft={setDraft}
      />
    ) : null;
  return {
    fields,
    reset,
    dirty: Boolean(draft),
    async save() {
      if (!draft) return;
      await draft.save();
      reset();
    },
  };
};

const isDirty = (changed: ControlsViewState["changed"], credentials: boolean) =>
  credentials || Object.keys(changed).length > 0;
const WorkbenchControlsForm = (props: WorkbenchControlsViewProps) => {
  const { workbench, contribution, placement, renderParamField } = props;
  const resource = placement.resource;
  const settingsPage = useContext(SettingsPageContext);
  const dialog = workbench.layout
    .getLayout()
    .regions.overlay.widgets.some((item) => item.widgetId === placement.instanceId);
  const layout = controlsLayout(dialog);
  const close = () => workbench.layout.closePanel(placement.instanceId);
  const pageParams = usePageParams(workbench, placement);
  const [state, setState] = useState<ControlsViewState>(initialState);
  const [pending, setPending] = useState(false);
  const credentials = useSettingsCredentials(contribution, pending);
  const changes = useRef(0);
  const query = {
    sourceId: contribution.id,
    queryScope: contribution.queryScope,
    dependency: { resourceKey: resourceKey(resource), resourceId: resource?.id },
    queryKey: JSON.stringify([contribution.id, resourceKey(resource), pageParams]),
  };
  const read = useRendererRead({
    ...query,
    notice: { title: contribution.title, visible: props.visible },
    workbench,
    ownerKey: rendererReadKey(placement),
    queryEvents: contribution.queryEvents,
    load: (signal) => contribution.executeQuery(resource, signal, pageParams),
    subscribe: contribution.subscribe,
  });
  const row = { id: resource?.id ?? "controls", resource };
  const mutations = useCollectionOperations(workbench, query, [row]);
  const accepted = read.acceptedValue;
  const rowId = row.id;
  const hasSettingsSave = Boolean(settingsPage && contribution.apply);
  const dirty = isDirty(state.changed, credentials.dirty);
  const editingSettings = hasSettingsSave && !contribution.updateValue && dirty;
  useEffect(() => {
    if (!accepted) {
      setState(initialState);
      return;
    }
    const result = accepted;
    const saved = projectControlValues(
      controlsValues(contribution.defaultValues, result),
      { id: rowId, resource },
      mutations.pending,
      contribution.id,
      query.queryScope?.projectId,
    );
    setState((previous) => ({
      ...previous,
      params: result.params ?? [],
      groups: result.groups ?? [],
      values: mergeControlDraft(previous.values, saved, previous.changed, editingSettings ? result : undefined),
      readOnly: Boolean(result.readOnly),
      loading: false,
    }));
  }, [
    accepted,
    editingSettings,
    contribution.defaultValues,
    contribution.id,
    mutations.pending,
    query.queryScope?.projectId,
    resource,
    rowId,
  ]);
  const readOnly = isReadOnly(state, contribution);
  const showFooter =
    Boolean(read.value) &&
    !state.loading &&
    !state.readOnly &&
    (Boolean(contribution.apply) || Boolean(contribution.reset));
  const handleChange = (id: string, input: ParamValue) => {
    const value = controlValueSchema.parse(input);
    // The command runs outside the setState updater: React may invoke updaters
    // twice (StrictMode), which would double-execute the update command.
    const values = { ...state.values, [id]: value };
    const revision = ++changes.current;
    if (contribution.updateValue)
      void runUserAction(workbench, "Update value", async () => {
        await mutations.submit(
          { rowId, attributes: { [id]: value } },
          () => contribution.updateValue!({ controlId: id, value, values, resource }),
          writeOptions,
        );
        setState((previous) => {
          if (previous.changed[id] !== revision) return previous;
          const changed = { ...previous.changed };
          delete changed[id];
          return { ...previous, changed };
        });
      });
    setState((prev) => ({
      ...prev,
      values: { ...prev.values, [id]: value },
      changed: { ...prev.changed, [id]: revision },
      error: undefined,
    }));
  };
  const submit = async (reset: boolean) => {
    setPending(true);
    setState((previous) => ({ ...previous, error: undefined }));
    try {
      await credentials.save();
      await mutations.submit(
        { rowId, attributes: reset ? (contribution.defaultValues ?? {}) : state.values },
        async () => {
          if (reset) await contribution.reset?.({ resource });
          else await contribution.apply?.({ values: state.values, resource });
        },
        writeOptions,
      );
      const settled = reset
        ? workbench.views.reads.peek<ControlsQueryResult>(collectionReadIdentity(query))?.data
        : undefined;
      setState((previous) => {
        const changed = Object.fromEntries(
          Object.entries(previous.changed).filter(([id, revision]) => state.changed[id] !== revision),
        );
        const values = reset
          ? mergeControlDraft(previous.values, controlsValues(contribution.defaultValues, settled ?? accepted), changed)
          : previous.values;
        return { ...previous, changed, values };
      });
    } catch (error) {
      setState((previous) => ({ ...previous, error: error instanceof Error ? error.message : String(error) }));
      if (settingsPage) throw error;
    } finally {
      setPending(false);
    }
  };
  useSettingsChanges(
    hasSettingsSave
      ? {
          dirty,
          saving: pending,
          onSave: () => submit(false),
          onReset: () => {
            credentials.reset();
            setState((previous) => ({
              ...previous,
              changed: {},
              error: undefined,
              values: controlsValues(contribution.defaultValues, read.acceptedValue),
            }));
          },
        }
      : undefined,
  );
  const actionError = state.error ? (
    <AlertMessage
      compact
      status="error"
      title={state.error}
      onClose={() => setState((previous) => ({ ...previous, error: undefined }))}
    />
  ) : null;
  if (settingsPage)
    return (
      <Stack gap="md" position="relative">
        {read.error ? <RendererReadNotice error={read.error} retry={read.retry} /> : null}
        <SettingsControlsReset contribution={contribution} pending={pending} submit={submit} error={actionError} />
        <ControlsContent
          state={read.value ? state : initialState}
          contribution={contribution}
          readOnly={readOnly || pending}
          onChange={handleChange}
          renderParamField={renderParamField}
        />
        {credentials.fields}
      </Stack>
    );
  return (
    <Stack position="relative" h={layout.height} minH="0" gap="0" bg="bg" overflow="hidden">
      {read.error ? <RendererReadNotice error={read.error} retry={read.retry} /> : null}
      {actionError && <ActionErrorSlot>{actionError}</ActionErrorSlot>}
      <ScrollArea flex="1" minH="0" minW="0" w="full" size="xs" contentProps={layout.contentProps}>
        {read.value || read.loading ? (
          <ControlsContent
            state={read.value ? state : initialState}
            contribution={contribution}
            readOnly={readOnly}
            onChange={handleChange}
            renderParamField={renderParamField}
          />
        ) : null}
      </ScrollArea>
      <ControlsFooter
        visible={showFooter}
        contribution={contribution}
        pending={pending}
        submit={submit}
        dialog={dialog}
        onClose={placement.closable ? close : undefined}
      />
    </Stack>
  );
};

const SettingsControlsReset = (props: Omit<ControlsFooterProps, "visible"> & { error: ReactNode }) => {
  const { t: translate } = useWorkbenchTranslation();
  if (!props.contribution.reset || props.contribution.apply) return null;
  return (
    <Flex gap="xs">
      <Box position="relative" flex="1" minW="0">
        {props.error && <ActionErrorSlot edge="top">{props.error}</ActionErrorSlot>}
      </Box>
      <Button
        size="sm"
        variant="ghost"
        disabled={props.pending}
        onClick={() => void props.submit(true).catch(() => undefined)}
      >
        {translate("resetDefaults")}
      </Button>
    </Flex>
  );
};

interface ControlsContentProps {
  state: ControlsViewState;
  contribution: RegisteredControlsRendererContribution;
  readOnly: boolean;
  onChange(id: string, value: ParamValue): void;
  renderParamField?: CommandParamFieldRenderer;
}
const ControlsContent = (props: ControlsContentProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { state, contribution, readOnly, onChange, renderParamField } = props;
  const settingsPage = useContext(SettingsPageContext);
  if (state.loading) return <SettingsContentSkeleton />;
  if (state.params.length || state.groups.length)
    return (
      <ParamEditor
        changeDelay={contribution.apply ? 0 : undefined}
        fullWidth={!settingsPage}
        params={state.params}
        groups={state.groups}
        defaultValues={state.values}
        readOnly={readOnly}
        onChange={onChange}
        renderHarnessControl={(param) => (
          <HarnessControl
            param={param}
            value={state.values[param.id] ?? param.defaultValue}
            readOnly={readOnly}
            renderParamField={renderParamField}
            onChange={(value) => onChange(param.id, value)}
          />
        )}
      />
    );
  return (
    <Box p="md">
      <Text textStyle="label/M/medium" color="fg">
        {contribution.emptyTitle || translate("noControls")}
      </Text>
      {contribution.emptyDescription ? (
        <Text textStyle="label/S/regular" color="fg.muted" mt="2xs">
          {contribution.emptyDescription}
        </Text>
      ) : null}
    </Box>
  );
};
