import { Box, Stack } from "@chakra-ui/react";
import type { ControlsQueryResult } from "@pstdio/sdk/extensions";
import type { InputGroup } from "@pstdio/ui/param-editor";
import type { ReactNode } from "react";
import { workbenchText } from "../../model/shared/localization";
import { ViewToolbarActions } from "../view-toolbar-actions";
import { controlActions, credentialPlacement } from "./control-draft";
import type { WorkbenchControlsViewProps } from "./controls-view";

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
  const { actions, inlineAction } = controlActions(contribution.toolbarActions, bindings, groupId);
  if (inlineTitle && !inlineAction) return null;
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
              inline:
                inlineTitle && groupId && inlineAction
                  ? { groupId, title: inlineTitle, id: inlineAction.id }
                  : undefined,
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
  layout: Pick<ControlsQueryResult, "actionBindings" | "readOnly"> & Parameters<typeof credentialPlacement>[0],
) => {
  const { actionBindings } = layout;
  const placement = credentialPlacement(layout);
  const grouped = placement.startsWith("group/");
  const groupForm = (group: InputGroup) => {
    // An empty collapsed group can use its single parameterized action as its content.
    if (
      !settingsPage ||
      props.contribution.updateValue ||
      !group.collapsible ||
      !group.defaultCollapsed ||
      group.params.length ||
      !actionBindings ||
      placement === `group/${group.id}`
    )
      return null;
    return actionRow(props, null, true, Boolean(layout.readOnly), actionBindings, group.id, group.title);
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
