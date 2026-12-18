import { Box, Stack, Text } from "@chakra-ui/react";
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
import { workbenchText } from "../../model/shared/localization";
import { runUserAction } from "../../model/shared/run-user-action";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";
import { SettingsPageContext, useSettingsChanges } from "../../shell/settings/settings-page-context";
import { projectControlValues } from "../collection-operation-projection";
import { RendererReadNotice } from "../renderer-read-notice";
import { collectionReadIdentity, useCollectionOperations } from "../use-collection-operations";
import { usePageParams } from "../use-page-params";
import { useRendererRead } from "../use-renderer-read";
import { mergeControlDraft } from "./control-draft";
import { controlsExtras, credentialPlacement, retainCredentialLayout } from "./controls-extras";
import { ControlsFooter } from "./controls-footer";
import { HarnessControl } from "./harness-control";
import { SettingsControlsReset } from "./settings-controls-reset";
import { useSettingsCredentials } from "./use-settings-credentials";

export interface WorkbenchControlsViewProps {
  workbench: WorkbenchCore;
  visible?: boolean;
  contribution: RegisteredControlsRendererContribution;
  placement: WorkbenchPanelInstance;
  renderParamField?: CommandParamFieldRenderer;
}
interface ControlsViewState {
  params: Param[];
  groups: InputGroup[];
  actionBindings?: ControlsQueryResult["actionBindings"];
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
const saveError = (error: unknown, savedCredentials: boolean) => {
  const detail = error instanceof Error ? error.message : String(error);
  return savedCredentials ? workbenchText("credentialsSavedSettingsFailed", { detail }) : detail;
};

const showControlsFooter = (
  state: ControlsViewState,
  contribution: RegisteredControlsRendererContribution,
  loaded: boolean,
) => loaded && !state.loading && !state.readOnly && Boolean(contribution.apply || contribution.reset);

const canShowCredentials = (contribution: RegisteredControlsRendererContribution, host: boolean) =>
  Boolean(
    host &&
      contribution.queryScope?.projectId &&
      contribution.queryScope?.extensionId &&
      contribution.apply &&
      !contribution.updateValue,
  );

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
  const changes = useRef(0);
  const supportsCredentials = canShowCredentials(contribution, Boolean(settingsPage?.credentialFields));
  const { i18n } = useWorkbenchTranslation();
  const locale = settingsPage ? i18n.resolvedLanguage : undefined;
  const query = {
    sourceId: contribution.id,
    queryScope: contribution.queryScope,
    dependency: { resourceKey: resourceKey(resource), resourceId: resource?.id },
    queryKey: JSON.stringify([contribution.id, resourceKey(resource), pageParams, supportsCredentials]),
  };
  const read = useRendererRead({
    ...query,
    notice: { title: contribution.title, visible: props.visible },
    workbench,
    ownerKey: rendererReadKey(placement),
    queryEvents: contribution.queryEvents,
    load: async (signal) => ({
      ...(await contribution.executeQuery(resource, signal, pageParams, supportsCredentials, locale)),
      displayLocale: locale,
    }),
    subscribe: contribution.subscribe,
  });
  const lastLocale = useRef(read.acceptedValue ? read.acceptedValue.displayLocale : locale);
  useEffect(() => {
    if (lastLocale.current === locale) return;
    lastLocale.current = locale;
    void read.retry();
  }, [locale, read.retry]);
  const row = { id: resource?.id ?? "controls", resource };
  const mutations = useCollectionOperations(workbench, query, [row]);
  const accepted = read.acceptedValue;
  const credentials = useSettingsCredentials(contribution, pending, state.readOnly, accepted?.credentialFields);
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
    setState((previous) => {
      const readOnly = Boolean(result.readOnly);
      // Changing parents would discard the host's uncontrolled password inputs.
      const layout =
        credentials.dirty && credentialPlacement(previous) !== credentialPlacement(result)
          ? retainCredentialLayout(previous, result)
          : result;
      return {
        ...previous,
        params: layout.params ?? [],
        groups: layout.groups ?? [],
        actionBindings: result.actionBindings,
        values: mergeControlDraft(previous.values, saved, previous.changed, editingSettings ? result : undefined),
        readOnly,
        loading: false,
      };
    });
  }, [
    accepted,
    credentials.dirty,
    editingSettings,
    contribution.defaultValues,
    contribution.id,
    mutations.pending,
    query.queryScope?.projectId,
    resource,
    rowId,
  ]);
  const readOnly = isReadOnly(state, contribution);
  const showFooter = showControlsFooter(state, contribution, Boolean(read.value));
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
    let savedCredentials = false;
    try {
      const forgetOnly = !reset && credentials.removeOnly && !Object.keys(state.changed).length;
      savedCredentials = await credentials.save(reset, { values: state.values, resource }, forgetOnly);
      if (forgetOnly) return;
      await mutations.submit(
        { rowId, attributes: reset ? (contribution.defaultValues ?? {}) : state.values },
        async () => {
          if (reset) await contribution.reset?.({ resource });
          else await contribution.apply?.({ values: state.values, resource });
        },
        writeOptions,
      );
      credentials.applied();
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
      const message = saveError(error, savedCredentials);
      setState((previous) => ({ ...previous, error: message }));
      if (settingsPage) throw new Error(message);
    } finally {
      setPending(false);
    }
  };
  useSettingsChanges(
    hasSettingsSave
      ? {
          dirty,
          saving: pending,
          disabled: state.readOnly,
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
  const closeError = () => setState((previous) => ({ ...previous, error: undefined }));
  const actionError = state.error ? (
    <AlertMessage compact status="error" title={state.error} onClose={closeError} />
  ) : null;
  const actionsDisabled = dirty || pending || state.readOnly || state.loading;
  const content = (
    <ControlsContent
      {...controlsExtras(props, credentials.fields, Boolean(settingsPage), actionsDisabled, state)}
      state={read.value ? state : initialState}
      contribution={contribution}
      readOnly={readOnly || (Boolean(settingsPage) && pending)}
      onChange={handleChange}
      renderParamField={renderParamField}
    />
  );
  if (settingsPage)
    return (
      <Stack gap="md" position="relative">
        {read.error ? <RendererReadNotice error={read.error} retry={read.retry} /> : null}
        <SettingsControlsReset
          dirty={dirty}
          contribution={contribution}
          pending={pending}
          submit={submit}
          error={actionError}
        />
        {content}
      </Stack>
    );
  return (
    <Stack position="relative" h={layout.height} minH="0" gap="0" bg="bg" overflow="hidden">
      {read.error ? <RendererReadNotice error={read.error} retry={read.retry} /> : null}
      {actionError && <ActionErrorSlot>{actionError}</ActionErrorSlot>}
      <ScrollArea flex="1" minH="0" minW="0" w="full" size="xs" contentProps={layout.contentProps}>
        {read.value || read.loading ? content : null}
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

interface ControlsContentProps {
  extras?: ReactNode;
  groupForm: (group: InputGroup) => ReactNode;
  groupFooter: (group: InputGroup) => ReactNode;
  groupActions?: (group: InputGroup) => ReactNode;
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
      <>
        <ParamEditor
          changeDelay={contribution.apply ? 0 : undefined}
          variant={settingsPage ? "settings" : "default"}
          fullWidth={!settingsPage}
          params={state.params}
          groups={state.groups}
          renderGroupForm={props.groupForm}
          renderGroupFooter={props.groupFooter}
          renderGroupActions={props.groupActions}
          defaultValues={state.values}
          readOnly={readOnly}
          onChange={onChange}
          renderHarnessControl={(param) => (
            <HarnessControl
              presentation={settingsPage ? "settings" : undefined}
              param={param}
              value={state.values[param.id] ?? param.defaultValue}
              readOnly={readOnly}
              renderParamField={renderParamField}
              onChange={(value) => onChange(param.id, value)}
            />
          )}
        />
        {props.extras}
      </>
    );
  if (props.extras) return props.extras;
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
