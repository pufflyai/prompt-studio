import type {
  ActionBarAction,
  CommandDefinition,
  Localizable,
  PlacementTabMenuGroup,
  PlacementTabMenuRow,
  ViewBody,
} from "pst-api-contracts/extension-kernel";
import type { ReactNode } from "react";
import { readElements } from "./components/children";
import type { ActionBarProps, ActionProps, LiveActionProps, SectionProps } from "./components/elements";

const rowProps = ["subject", "command", "icon", "label", "destructive"];
const liveProps = ["id", "command", "params", "open", "label", "icon", "iconColor", "selected", "disabled"];
const conditionProps = ["when", "disabledWhen", "disabledReason"];
const viewProps = [...rowProps, ...conditionProps, "variant", "placement"];

/** The host would drop a property that has no use in its place, so name it instead. */
const rejectOtherProps = (action: object, allowed: readonly string[], place: string, hint = "") => {
  const other = Object.entries(action).find(([name, value]) => value !== undefined && !allowed.includes(name));
  if (other) throw new Error(`An action ${place} cannot have "${other[0]}"${hint}`);
};

export const checkViewAction = (action: ActionProps, view: string) =>
  rejectOtherProps(action, viewProps, `in view "${view}"`, ". Put an action with params, open or selected inside Live");

/** The host tells sections, and the actions in one group, apart by their ids. */
const withOwnIds = <Row extends { id: string }>(rows: Row[], place: string, name = "actions") => {
  const ids = rows.map(({ id }) => id);
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated) throw new Error(`Two ${name} in ${place} have the id "${repeated}". Give each an id of its own`);
  return rows;
};

/** Reads `Action` elements. An action without a label is named after its command. */
export const createActionReader = (commands: readonly Pick<CommandDefinition, "id" | "title">[]) => {
  const titles = new Map(commands.map((command) => [command.id, command.title]));

  const labelOf = ({ command, label }: ActionProps | LiveActionProps, place: string): Localizable<string> => {
    const text = label ?? (command && titles.get(command.id));
    if (!text) throw new Error(`Give the action ${command ? `"${command.id}" ` : ""}in ${place} a label`);
    return text;
  };

  const liveRow = (
    props: LiveActionProps,
    index: number,
    place: string,
  ): PlacementTabMenuRow & Pick<ActionBarAction, "action"> => {
    rejectOtherProps(props, liveProps, `in ${place}`);
    const { id, command, params, open, label: _label, ...row } = props;
    const action = command ? { kind: "command" as const, target: { command, ...(params && { params }) } } : open;
    return { ...row, id: id ?? command?.id ?? `action-${index}`, label: labelOf(props, place), action };
  };
  const liveRows = (nodes: ReactNode, place: string) =>
    withOwnIds(
      readElements(nodes, ["Action"], place).map(({ props }, index) =>
        liveRow(props as unknown as LiveActionProps, index, place),
      ),
      place,
    );

  const liveSections = (nodes: ReactNode): PlacementTabMenuGroup[] => {
    const sections: PlacementTabMenuGroup[] = [];
    const loose: PlacementTabMenuRow[] = [];
    for (const [index, { name, props }] of readElements(nodes, ["Section", "Action"], "Live").entries()) {
      if (name === "Action") {
        if (!loose.length) sections.push({ id: "loose-actions", rows: loose });
        loose.push(liveRow(props as unknown as LiveActionProps, index, "Live"));
        continue;
      }
      const { children, ...section } = props as unknown as SectionProps;
      sections.push({ ...section, rows: liveRows(children, "Section") });
    }
    withOwnIds(loose, "Live");
    return withOwnIds(sections, "Live", "sections");
  };

  const actionBar = ({ children, ...bar }: Omit<ActionBarProps, "id">): ViewBody => ({
    ...bar,
    kind: "actionBar",
    query: async (...args) => ({
      items: liveRows(await children(...args), "ActionBar").map(({ iconColor, ...item }) => {
        if (iconColor) throw new Error(`The action "${item.id}" in ActionBar cannot have an iconColor`);
        return item;
      }),
    }),
  });

  /** Menu entries for the rows of a table, board or list. */
  const rowActions = (actions: ActionProps[], place: string) =>
    actions.map((action) => {
      const { subject, command, icon, destructive } = action;
      rejectOtherProps(action, rowProps, `for "${subject}" in ${place}`);
      const label = labelOf(action, place);
      return { id: command.id, command, label, ...(icon && { icon }), ...(destructive && { destructive }) };
    });

  return { actionBar, liveSections, rowActions };
};
