import type {
  CommandRef,
  JsonObject,
  Localizable,
  NavigationTarget,
  PlacementTabMenuGroup,
  PlacementTabMenuRow,
  ViewBody,
  ViewChild,
  ViewToolbarAction,
} from "pst-api-contracts/extension-kernel";
import type { ReactNode } from "react";
import type { DefinedView } from "../define-view";

type Child<K extends ViewChild["kind"]> = Omit<Extract<ViewChild, { kind: K }>, "kind">;
type Source<K extends ViewBody["kind"]> = Omit<Extract<ViewBody, { kind: K }>, "kind">;

interface ContentIdentity {
  /** Required for content after the first. The first one uses the view's id. */
  id?: string;
}
interface WithParts extends ContentIdentity {
  /** The parts of the component in the order you want, all of them. Leave this out for the normal layout. */
  children?: ReactNode;
}
type WithoutActions<T> = Omit<T, "rowActions" | "selectionActions" | "selectionMode" | "toolbarActions">;

export type KanbanProps = WithParts & WithoutActions<Source<"kanban">>;
export type ListProps = WithParts & WithoutActions<Source<"resourceList">>;
export type TableProps = WithParts & WithoutActions<Source<"dataTable">>;
export type TreeProps = WithParts &
  Omit<Source<"tree">, "children"> & {
    /** Reads the rows under a row when someone opens it. */
    loadChildren?: Source<"tree">["children"];
  };
export type FileProps = WithParts & Source<"file">;
export type ChatProps = WithParts & Source<"chat">;
export type TerminalProps = ContentIdentity & Source<"terminal">;
export type ControlsProps = WithParts &
  Omit<Source<"controls">, "toolbarActions"> & {
    /** Buttons inside the form. The query places them in a group with `actionBindings`. */
    actions?: readonly ViewToolbarAction[];
  };

export interface IncludeProps {
  view: DefinedView;
}
export type PanelProps = Omit<Child<"panel">, "view"> & {
  /** The panel's name. Optional when the panel only includes another view, which has its own. */
  title?: Localizable<string>;
  icon?: string;
  children: ReactNode;
};

export interface TabsProps {
  /** The id of the section that opens first. The first one when omitted. */
  default?: string;
  /** Only `Tab`s. */
  children: ReactNode;
}
export interface TabProps {
  /** Names the section in the page's URL and in links: `{ kind: "page", page, tab: id }`. */
  id: string;
  title: Localizable<string>;
  icon?: string;
  children: ReactNode;
}

export type ActionProps = Omit<Child<"action">, "layout" | "subject" | "placement"> & {
  /**
   * `floating` lays the button over the content. `menu` lists the action in the menu of the page or tab, without a
   * button. Otherwise the button sits where you write it: in a toolbar, or with the page's buttons.
   */
  placement?: "floating" | "menu";
} & {
  /**
   * What the action works on: this view, each row, the selected rows, or the selected text.
   * A row action receives `rowId`. An action for selected rows receives `rowIds`.
   * Declare what a resource offers everywhere as `actions` on its resource kind.
   */
  subject: "view" | "row" | "rows" | "selection";
  /** Color an action for rows as one that removes data. */
  destructive?: boolean;
};
/** An action whose label, target or presence follows data. */
export type LiveActionProps = Pick<PlacementTabMenuRow, "icon" | "iconColor" | "selected" | "disabled"> & {
  id?: string;
  label?: Localizable<string>;
} & (
    | { command: CommandRef; params?: JsonObject; open?: never }
    | { open: NavigationTarget; command?: never; params?: never }
  );

export interface ActionBarProps extends ContentIdentity, Omit<Source<"actionBar">, "query"> {
  /** The bar's `Action`s for the current resource. */
  children: (...args: Parameters<Source<"actionBar">["query"]>) => ReactNode | Promise<ReactNode>;
}

type LiveQuery = NonNullable<Child<"live">["query"]>;
export interface LiveProps {
  children: (...args: Parameters<LiveQuery>) => ReactNode | Promise<ReactNode>;
  refreshEvents?: Child<"live">["refreshEvents"];
}
export type SectionProps = Omit<PlacementTabMenuGroup, "rows"> & { children?: ReactNode };

export const contentKinds = {
  Kanban: "kanban",
  List: "resourceList",
  Table: "dataTable",
  Tree: "tree",
  Controls: "controls",
  File: "file",
  Chat: "chat",
  Terminal: "terminal",
  ActionBar: "actionBar",
} as const;
export type ContentName = keyof typeof contentKinds;

// The name travels with the function. An extension bundle can hold its own copy of this module.
const element = <Props>(viewElement: string) => Object.assign((_props: Props): ReactNode => null, { viewElement });
const part = (name: string) => element<object>(name);
const group = (name: string) => element<{ children?: ReactNode }>(name);
/** The bar of a collection. With children, it holds these controls. Without, it has its normal ones. */
const collectionParts = <Name extends "Kanban" | "List" | "Table">(name: Name) => ({
  Toolbar: group(`${name}.Toolbar`),
  /** Search, filters and display settings. */
  Filters: part(`${name}.Filters`),
  /** The saved views. */
  Views: part(`${name}.Views`),
});

/** A board with columns and cards. */
export const Kanban = Object.assign(element<KanbanProps>("Kanban"), {
  ...collectionParts("Kanban"),
  Content: group("Kanban.Content"),
  Dialog: part("Kanban.Dialog"),
  /** The layout of every card, inside `Kanban.Content`. */
  Card: group("Kanban.Card"),
  Heading: part("Kanban.Heading"),
  Title: part("Kanban.Title"),
  Properties: part("Kanban.Properties"),
});
/** Resources in rows, with optional groups. */
export const List = Object.assign(element<ListProps>("List"), {
  ...collectionParts("List"),
  Content: part("List.Content"),
  Dialog: part("List.Dialog"),
});
export const Table = Object.assign(element<TableProps>("Table"), {
  ...collectionParts("Table"),
  Content: part("Table.Content"),
  Pagination: part("Table.Pagination"),
});
export const Tree = Object.assign(element<TreeProps>("Tree"), {
  Header: part("Tree.Header"),
  Navigation: part("Tree.Navigation"),
  Search: part("Tree.Search"),
  Notice: part("Tree.Notice"),
  Nodes: part("Tree.Nodes"),
  Footer: part("Tree.Footer"),
  Dialogs: part("Tree.Dialogs"),
});
/** A form. */
export const Controls = Object.assign(element<ControlsProps>("Controls"), {
  Notice: part("Controls.Notice"),
  Actions: part("Controls.Actions"),
  Fields: part("Controls.Fields"),
  Footer: part("Controls.Footer"),
});
/** A document or code editor. */
export const File = Object.assign(element<FileProps>("File"), {
  Header: part("File.Header"),
  Editor: part("File.Editor"),
});
export const Chat = Object.assign(element<ChatProps>("Chat"), {
  Transcript: part("Chat.Transcript"),
  Composer: part("Chat.Composer"),
});
export const Terminal = element<TerminalProps>("Terminal");
/** A rail of tools, such as those of a drawing app. */
export const ActionBar = element<ActionBarProps>("ActionBar");
/** Put the parts of a component side by side. */
export const Row = group("Row");
/** Put the parts of a component below each other. */
export const Column = group("Column");
/** A view that is defined elsewhere, such as a webview or a view that several pages share. */
export const Include = element<IncludeProps>("Include");
/** Content beside the view, with a button that opens and closes it. */
export const Panel = element<PanelProps>("Panel");
/** Sections of a page, of which one shows at a time. They are the main content of their view. */
export const Tabs = element<TabsProps>("Tabs");
/** One section inside `Tabs`. It holds what a view can hold, except more `Tabs`. */
export const Tab = element<TabProps>("Tab");
/** A button that runs a command. */
export const Action = element<ActionProps | LiveActionProps>("Action");
/** Actions that depend on data. */
export const Live = element<LiveProps>("Live");
/** A named group of actions inside `Live`. */
export const Section = element<SectionProps>("Section");
/** Push the controls after it to the end of the toolbar. */
export const Spacer = part("Spacer");
/** Comments and changes of the resource the view shows. Declare `activity` on that resource's kind. */
export const Activity = part("Activity");
