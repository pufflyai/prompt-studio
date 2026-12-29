import type {
  ExtensionDefinition,
  ViewBody,
  ViewChild,
  ViewContribution,
  ViewPresentation,
} from "pst-api-contracts/extension-kernel";
import type { ReactNode } from "react";
import { collectionQueryIndex } from "./collection-view";
import { readElements, type ViewElement } from "./components/children";
import {
  type ActionBarProps,
  type ActionProps,
  type ContentName,
  type ControlsProps,
  contentKinds,
  type IncludeProps,
  type LiveProps,
  type PanelProps,
  type TabsProps,
  type TreeProps,
} from "./components/elements";
import { checkViewAction, createActionReader } from "./compose-actions";
import { composeParts } from "./compose-parts";
import { readTabs } from "./compose-tabs";
import type { ComposedViewBody, DefinedView } from "./define-view";

type Identity = Omit<DefinedView, "body">;
interface Layout {
  view: Identity;
  body?: ViewBody;
  presentation?: ViewPresentation;
  content: ViewChild[];
  /** What stands beside the content, rather than in its toolbar. Actions and panels belong to the page. */
  beside: ViewChild[];
  /** Views that this one needs beside it: the contents of its panels, and the views it includes. */
  parts: ViewContribution[];
  rowActions: ActionProps[];
  selectionActions: ActionProps[];
}

const contentNames = Object.keys(contentKinds) as ContentName[];
/** What a panel or tab can hold. Only a whole view can have tabs, because the page's URL names one of them. */
const partElements = [...contentNames, "Include", "Panel", "Action", "Live", "Activity"];
const layoutElements = [...partElements, "Tabs"];
const mainElements = [...contentNames, "Include", "Activity", "Tabs"];
const isContent = (name: string): name is ContentName => name in contentKinds;
const once = { live: "Live", activity: "Activity" };
const maxElements = 64;
const actionLayout = ["icon", "label"];

const withQueryMode = (body: ViewBody): ViewBody => {
  if (body.kind !== "kanban" && body.kind !== "resourceList" && body.kind !== "dataTable") return body;
  if (body.queryMode === "static" && (!Number.isInteger(body.maxRows) || body.maxRows! < 1 || body.maxRows! > 500))
    throw new Error("Static collection views require maxRows between 1 and 500");
  const queryMode = body.queryMode ?? (collectionQueryIndex(body.query) ? "paged" : undefined);
  return queryMode ? { ...body, queryMode } : body;
};

/** Turn the views of one extension into the flat list of single-body views that the host reads. */
export const composeViews = (
  views: readonly DefinedView[],
  commands: NonNullable<ExtensionDefinition["commands"]>,
): ViewContribution[] => {
  const actions = createActionReader(commands);

  // Several pages can include one view, so each is composed once. A view without a result yet includes itself.
  const results = new Map<DefinedView, ViewContribution[] | undefined>();
  const compose = (view: DefinedView): ViewContribution[] => {
    if (results.has(view)) {
      const known = results.get(view);
      if (!known) throw new Error(`View "${view.id}" includes itself`);
      return known;
    }
    results.set(view, undefined);
    const { body, ...identity } = view;
    const composed =
      body.kind === "composed" ? arrange(identity, readView(view.id, render(view.id, body))) : [{ ...identity, body }];
    results.set(view, composed);
    return composed;
  };

  const render = (id: string, body: ComposedViewBody) => {
    try {
      return body.render() as ReactNode;
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      throw new Error(
        `The render function of view "${id}" failed: ${reason}. It describes a layout once, so it cannot use React hooks. Use a webview for your own React code: defineView with kind "webview"`,
        { cause },
      );
    }
  };
  const readView = (id: string, nodes: ReactNode) => readElements(nodes, layoutElements, `view "${id}"`);

  /** Compose what a panel or tab holds. One that only includes a view shows that view itself, with its saved state. */
  const addPart = (
    layout: Layout,
    place: string,
    path: string,
    { title, icon, children }: Pick<PanelProps, "title" | "icon" | "children">,
  ) => {
    const elements = readElements(children, partElements, place);
    const [only] = elements;
    const included = elements.length === 1 && only.name === "Include";
    if (!included && !title) throw new Error(`Give ${place} a title`);
    const partId = `${layout.view.id}.${path}`;
    const parts = included
      ? compose((only.props as unknown as IncludeProps).view)
      : arrange({ id: partId, title: title!, icon, ref: { kind: "view", id: partId } }, elements);
    if (parts[0].body.kind === "tabs") throw new Error(`Tabs cannot be placed in ${place}, also not with Include`);
    layout.parts.push(...parts);
    return parts[0].ref;
  };

  const addPanel = (layout: Layout, { title, icon, children, ...panel }: PanelProps) => {
    const place = `panel "${panel.id}" of view "${layout.view.id}"`;
    const view = addPart(layout, place, panel.id, { title, icon, children });
    layout.beside.push({ ...panel, kind: "panel", view });
  };

  const addTabs = (layout: Layout, props: TabsProps) => {
    const place = `view "${layout.view.id}"`;
    const tabs = readTabs(props, place).map((tab) => ({
      id: tab.id,
      title: tab.title,
      ...(tab.icon && { icon: tab.icon }),
      // A panel beside the sections can have the same id as one of them.
      view: addPart(layout, `tab "${tab.id}" of ${place}`, `tab.${tab.id}`, tab),
    }));
    layout.body = { kind: "tabs", ...(props.default && { default: props.default }), tabs };
    layout.content.push({ kind: "body" });
  };

  const checkTabs = ({ view, body, content }: Layout, name: string) => {
    if (!mainElements.includes(name)) return;
    if (name === "Tabs" ? content.length : body?.kind === "tabs")
      throw new Error(`Tabs must be the only content of view "${view.id}". Put its other content in a Tab`);
  };

  const addInclude = (layout: Layout, view: DefinedView) => {
    const [included, ...parts] = compose(view);
    if (included.body.kind === "tabs") checkTabs(layout, "Tabs");
    if (layout.body) {
      layout.parts.push(included, ...parts);
      layout.content.push({ kind: "include", view: view.ref });
      return;
    }
    layout.body = included.body;
    layout.presentation = included.presentation;
    layout.content.push(...(included.content ?? [{ kind: "body" as const }]));
    layout.parts.push(...parts);
  };

  const contentBody = (name: ContentName, props: Record<string, unknown>) => {
    if (name === "ActionBar") return actions.actionBar(props as unknown as ActionBarProps);
    // In JSX, `children` holds the parts and `actions` the buttons of a form. The host has other names for both.
    const { actions: toolbarActions, loadChildren, ...source } = props as unknown as ControlsProps & TreeProps;
    return withQueryMode({
      ...source,
      ...(toolbarActions && { toolbarActions }),
      ...(loadChildren && { children: loadChildren }),
      kind: contentKinds[name],
    } as unknown as ViewBody);
  };

  const addContent = (layout: Layout, name: ContentName, { id: partId, ...props }: Record<string, unknown>) => {
    if (layout.body) {
      if (!partId) throw new Error(`Give the second ${name} in view "${layout.view.id}" an id`);
      const id = `${layout.view.id}.${partId}`;
      const ref = { kind: "view", id } as const;
      layout.parts.push(...arrange({ id, title: layout.view.title, ref }, [{ name, props }]));
      layout.content.push({ kind: "include", view: ref });
      return;
    }
    // The children of an ActionBar are its actions. Those of any other component are its parts.
    const { children, ...source } = props;
    const { presentation, toolbar } =
      name === "ActionBar" ? {} : composeParts(name, children as ReactNode, layout.view.id);
    layout.body = contentBody(name, name === "ActionBar" ? props : source);
    layout.presentation = presentation;
    const controls = toolbar?.controls.map((element) => toolbarControl(layout, element)) ?? [];
    const main = { kind: "body" as const };
    layout.content.push(...(toolbar?.edge === "below" ? [main, ...controls] : [...controls, main]));
  };

  const liveControl = ({ children, refreshEvents }: LiveProps) => {
    const query = async (...args: Parameters<LiveProps["children"]>) => ({
      content: actions.liveSections(await children(...args)),
    });
    return { kind: "live" as const, query, ...(refreshEvents && { refreshEvents }) };
  };

  const viewAction = (layout: Layout, action: ActionProps) => {
    checkViewAction(action, layout.view.id);
    const { subject, destructive, ...rest } = action;
    if (subject !== "view" && subject !== "selection")
      throw new Error(
        `The action "${rest.command?.id}" in view "${layout.view.id}" needs the subject "view", "row", "rows" or "selection". Declare the actions of a resource on its resource kind`,
      );
    if (destructive) throw new Error(`Only an action for "row" or "rows" can be destructive`);
    return { ...rest, subject, kind: "action" as const, layout: actionLayout };
  };

  const toolbarControl = (layout: Layout, { name, props }: ViewElement): ViewChild => {
    if (name === "Live") return liveControl(props as unknown as LiveProps);
    if (name === "Spacer") return { kind: "spacer" };
    if (name.endsWith(".Filters")) return { kind: "filters" };
    if (name.endsWith(".Views")) return { kind: "views" };
    const action = props as unknown as ActionProps;
    if (action.subject !== "view")
      throw new Error(`An action in the toolbar of view "${layout.view.id}" needs the subject "view"`);
    return viewAction(layout, action);
  };

  const add = (layout: Layout, { name, props }: ViewElement) => {
    checkTabs(layout, name);
    if (name === "Tabs") return addTabs(layout, props as unknown as TabsProps);
    if (isContent(name)) return addContent(layout, name, props);
    if (name === "Include") return addInclude(layout, (props as unknown as IncludeProps).view);
    if (name === "Panel") return addPanel(layout, props as unknown as PanelProps);
    if (name === "Live") return layout.beside.push(liveControl(props as unknown as LiveProps));
    if (name === "Activity") return layout.content.push({ kind: "activity" });
    const action = props as unknown as ActionProps;
    if (action.subject === "row") return layout.rowActions.push(action);
    if (action.subject === "rows") return layout.selectionActions.push(action);
    layout.beside.push(viewAction(layout, action));
  };

  const withRowActions = (layout: Layout, body: ViewBody): ViewBody => {
    const { view, rowActions, selectionActions } = layout;
    const place = `view "${view.id}"`;
    const collection = body.kind === "dataTable" || body.kind === "kanban" || body.kind === "resourceList";
    if (rowActions.length && !collection)
      throw new Error(`An action for "row" needs a Table, Kanban or List as the first component of ${place}`);
    if (selectionActions.length && body.kind !== "dataTable")
      throw new Error(`An action for "rows" needs a Table as the first component of ${place}`);
    // An included view can bring actions of its own.
    const included = body as { rowActions?: object[]; selectionActions?: object[] };
    return {
      ...body,
      ...(rowActions.length && {
        rowActions: [...(included.rowActions ?? []), ...actions.rowActions(rowActions, place)],
      }),
      ...(selectionActions.length && {
        selectionMode: "multiple" as const,
        selectionActions: [...(included.selectionActions ?? []), ...actions.rowActions(selectionActions, place)],
      }),
    } as ViewBody;
  };

  const arrange = (view: Identity, elements: ViewElement[]): ViewContribution[] => {
    const layout: Layout = {
      view,
      content: [],
      beside: [],
      parts: [],
      rowActions: [],
      selectionActions: [],
    };
    for (const element of elements) add(layout, element);
    if (!layout.body)
      throw new Error(`View "${view.id}" needs content, such as ${contentNames.join(", ")}, Tabs or Include`);
    // A toolbar of its own keeps its buttons, so mark the ones beside it as the page's.
    const ownToolbar = layout.content.some(({ kind }) => kind === "filters");
    const beside = layout.beside.map((child) =>
      ownToolbar && child.kind === "action" && !child.placement ? { ...child, placement: "page" as const } : child,
    );
    const content = layout.content.flatMap((child) => (child.kind === "body" ? [...beside, child] : child));
    if (content.length > maxElements)
      throw new Error(`View "${view.id}" can hold at most ${maxElements} components (found ${content.length})`);
    // An included view brings its own controls, so count what the view holds in the end.
    for (const [kind, name] of Object.entries(once))
      if (content.filter((child) => child.kind === kind).length > 1)
        throw new Error(`Use one ${name} in view "${view.id}"`);
    return [
      {
        ...view,
        ...(layout.presentation && { presentation: layout.presentation }),
        body: withRowActions(layout, layout.body),
        ...(content.length > 1 && { content }),
      },
      ...layout.parts,
    ];
  };

  const composed = new Map<string, ViewContribution>();
  for (const part of views.flatMap(compose)) {
    if (composed.has(part.id) && composed.get(part.id) !== part) throw new Error(`Two views use the id "${part.id}"`);
    composed.set(part.id, part);
  }
  return [...composed.values()];
};
