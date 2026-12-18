import { Box, Stack } from "@chakra-ui/react";
import type { ControlsQueryResult } from "@pstdio/sdk/extensions";
import type { InputGroup, Param } from "@pstdio/ui/param-editor";
import type { ReactNode } from "react";
import { workbenchText } from "../../model/shared/localization";
import { uniqueToolbarActions, ViewToolbarActions } from "../view-toolbar-actions";
import type { WorkbenchControlsViewProps } from "./controls-view";

export const credentialPlacement = ({
  params,
  groups,
}: {
  params?: unknown[];
  groups?: { id: string; collapsible?: boolean; params?: unknown[] }[];
}) => {
  if (
    !params?.length &&
    groups?.[0] &&
    ((groups.length === 1 && groups[0].collapsible) || (groups[0].params?.length === 0 && !groups[0].collapsible))
  )
    return `group/${groups[0].id}`;
  return params?.length || groups?.length ? "footer" : "standalone";
};

// A dirty password needs a stable parent, but restrictions on ordinary fields must refresh.
export const retainCredentialLayout = (
  previous: { params: Param[]; groups: InputGroup[] },
  result: ControlsQueryResult,
) => {
  const params = [...(result.params ?? []), ...(result.groups ?? []).flatMap((group) => group.params)];
  const current = new Map(params.map((param) => [param.id, param]));
  const refresh = (param: Param): Param => current.get(param.id) ?? { ...param, readOnly: true };
  return {
    params: previous.params.map(refresh),
    groups: previous.groups.map((group) => ({ ...group, params: group.params.map(refresh) })),
  };
};

const actionRow = (
  props: WorkbenchControlsViewProps,
  credentials: ReactNode,
  settingsPage: boolean,
  disabled: boolean,
  bindings?: ControlsQueryResult["actionBindings"],
  groupId?: string,
  inlineTitle?: string,
) => {
  const { contribution } = props;
  const declared = uniqueToolbarActions(contribution.toolbarActions);
  const actions =
    bindings?.flatMap((binding) => {
      if (binding.groupId !== groupId) return [];
      const action = declared?.find((item) => item.id === binding.id);
      if (!action) return [];
      return [{ ...action, args: { ...(typeof action.args === "object" ? action.args : {}), ...binding.params } }];
    }) ?? declared;
  const forms = actions?.filter((action) => action.params && Object.keys(action.params).length);
  if (inlineTitle && forms?.length !== 1) return null;
  const toolbar = actions?.length ? (
    <ViewToolbarActions
      workbench={props.workbench}
      actions={actions}
      context={{ resource: props.placement.resource }}
      renderParamField={props.renderParamField}
      settings={
        settingsPage
          ? {
              menuLabel: workbenchText("actionsFor", { name: contribution.title }),
              disabled,
              group: Boolean(groupId),
              inline: inlineTitle && forms?.[0] ? { title: inlineTitle, id: forms[0].id } : undefined,
            }
          : undefined
      }
    />
  ) : null;
  if (!toolbar && !credentials) return null;
  return (
    <Stack gap="sm">
      {credentials}
      {toolbar}
    </Stack>
  );
};

export const controlsExtras = (
  props: WorkbenchControlsViewProps,
  credentials: ReactNode,
  settingsPage: boolean,
  disabled: boolean,
  layout: Pick<ControlsQueryResult, "actionBindings"> & Parameters<typeof credentialPlacement>[0],
) => {
  const { actionBindings } = layout;
  const placement = credentialPlacement(layout);
  const grouped = placement.startsWith("group/");
  const groupForm = (group: InputGroup) => {
    // An empty collapsed group can use its single parameterized action as its content.
    if (
      !settingsPage ||
      !group.collapsible ||
      !group.defaultCollapsed ||
      group.params.length ||
      !actionBindings ||
      placement === `group/${group.id}`
    )
      return null;
    return actionRow(props, null, true, disabled, actionBindings, group.id, group.title);
  };
  const footer = actionRow(props, credentials, settingsPage, disabled, actionBindings);
  const groupActions = ({ id }: { id: string }) =>
    actionBindings && actionRow(props, null, settingsPage, disabled, actionBindings, id);
  const groupFooter = ({ id }: { id: string }) => {
    // Settings pages show a group's actions at the end of its heading.
    const actions = settingsPage ? null : groupActions({ id });
    const extras = placement === `group/${id}` ? footer : null;
    return actions || extras ? (
      <Box p="sm">
        {actions}
        {extras}
      </Box>
    ) : null;
  };
  return {
    groupForm,
    extras: grouped ? null : footer,
    groupFooter,
    groupActions: settingsPage ? groupActions : undefined,
  };
};
