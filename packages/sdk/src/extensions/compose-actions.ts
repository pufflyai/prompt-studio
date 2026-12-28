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

/** Reads `Action` elements. An action without a label is named after its command. */
export const createActionReader = (commands: readonly Pick<CommandDefinition, "id" | "title">[]) => {
  const titles = new Map(commands.map((command) => [command.id, command.title]));

  const labelOf = ({ command, label }: ActionProps | LiveActionProps, place: string): Localizable<string> => {
    const text = label ?? (command && titles.get(command.id));
    if (!text) throw new Error(`Give the action ${command ? `"${command.id}" ` : ""}in ${place} a label`);
    return text;
  };

  const liveRow = (props: LiveActionProps, index: number): PlacementTabMenuRow & Pick<ActionBarAction, "action"> => {
    const { id, command, params, open, label: _label, ...row } = props;
    const action = command ? { kind: "command" as const, target: { command, ...(params && { params }) } } : open;
    return { ...row, id: id ?? command?.id ?? `action-${index}`, label: labelOf(props, "Live"), action };
  };
  const liveRows = (nodes: ReactNode, place: string) =>
    readElements(nodes, ["Action"], place).map(({ props }, index) =>
      liveRow(props as unknown as LiveActionProps, index),
    );

  const liveSections = (nodes: ReactNode): PlacementTabMenuGroup[] => {
    const sections: PlacementTabMenuGroup[] = [];
    const loose: PlacementTabMenuRow[] = [];
    for (const [index, { name, props }] of readElements(nodes, ["Section", "Action"], "Live").entries()) {
      if (name === "Action") {
        if (!loose.length) sections.push({ id: "actions", rows: loose });
        loose.push(liveRow(props as unknown as LiveActionProps, index));
        continue;
      }
      const { children, ...section } = props as unknown as SectionProps;
      sections.push({ ...section, rows: liveRows(children, "Section") });
    }
    return sections;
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
      const { command, icon, destructive } = action;
      const label = labelOf(action, place);
      return { id: command.id, command, label, ...(icon && { icon }), ...(destructive && { destructive }) };
    });

  return { actionBar, liveSections, rowActions };
};
