import { expect, test } from "bun:test";
import { type ReactNode, useState } from "react";
import {
  Action,
  ActionBar,
  Activity,
  Controls,
  Include,
  Kanban,
  List,
  Live,
  Panel,
  Row,
  Section,
  Spacer,
  Table,
  Terminal,
  Tree,
} from "./components";
import {
  type DefinedView,
  defineCommand,
  defineExtension,
  defineResourceKind,
  defineView,
  extendResourceKind,
  packageAsset,
  params,
  type ViewLayout,
  workbenchResourceKinds,
} from "./index";

const add = defineCommand({ id: "add", title: "Add item", async run() {} });
const remove = defineCommand({
  id: "remove",
  title: "Remove",
  params: { rowId: params.text({ required: true }) },
  async run() {},
});
const query = () => ({ rows: [] });
const composed = (id: string, render: () => ReactNode) =>
  defineView({ id, title: id, body: { kind: "composed", render: () => render() as ViewLayout } });
const compose = (...views: DefinedView[]) => defineExtension({ commands: [add, remove], views }).views;
const page = composed("page", () => <Terminal session={() => ({})} />);
const website = defineView({
  id: "website",
  title: "Website",
  body: { kind: "webview", entry: packageAsset("./website.tsx", import.meta.url) },
});

test("a view with one component is that component, and a webview stays as it is", () => {
  const [board, web] = compose(
    composed("board", () => <Kanban query={query} />),
    website,
  );
  expect(board).toEqual({ id: "board", title: "board", ref: { kind: "view", id: "board" }, body: board.body });
  expect(board.body).toEqual({ kind: "kanban", query });
  expect<unknown>(web).toEqual(website);
});

test("a tree reads the rows under a row when it opens, and can still list its parts", () => {
  const loadChildren = async () => [{ id: "readme", label: "readme.md" }];
  const tree = (parts?: ReactNode) =>
    composed("files", () => (
      <Tree body={() => []} loadChildren={loadChildren}>
        {parts}
      </Tree>
    ));
  const parts = [Tree.Header, Tree.Navigation, Tree.Search, Tree.Notice, Tree.Nodes, Tree.Footer, Tree.Dialogs];
  for (const view of [tree(), tree(parts.map((Part, index) => <Part key={index} />))]) {
    const [{ body }] = defineExtension({ views: [view] }).views;
    expect(body).toMatchObject({ kind: "tree", children: loadChildren });
    expect(body).not.toHaveProperty("loadChildren");
  }
});

test("a toolbar keeps its order, and controls beside the component join the page's buttons", () => {
  const [board] = compose(
    composed("board", () => (
      <>
        <Kanban query={query}>
          <Kanban.Toolbar>
            <Kanban.Filters />
            <Kanban.Views />
            <Spacer />
            <Action subject="view" variant="primary" command={add.ref} />
          </Kanban.Toolbar>
          <Kanban.Content />
          <Kanban.Dialog />
        </Kanban>
        {false} <Action subject="view" command={remove.ref} />
        <Action subject="view" command={remove.ref} label="Remove all" placement="menu" />
        <Activity />
      </>
    )),
  );
  expect(board.content?.map(({ kind }) => kind)).toEqual([
    "filters",
    "views",
    "spacer",
    "action",
    "action",
    "action",
    "body",
    "activity",
  ]);
  expect(board.content?.[3]).toEqual({
    kind: "action",
    subject: "view",
    variant: "primary",
    command: add.ref,
    layout: ["icon", "label"],
  });
  expect(board.content?.[4]).toMatchObject({ command: remove.ref, placement: "page" });
  expect(board.content?.[5]).toMatchObject({ label: "Remove all", placement: "menu" });
});

test("a component keeps the order of the parts it lists", () => {
  const parts = (children: ReactNode) => compose(composed("board", () => <Kanban query={query}>{children}</Kanban>))[0];
  expect(parts(undefined)).not.toHaveProperty("presentation");
  const board = parts(
    <>
      <Kanban.Content>
        <Kanban.Card>
          <Kanban.Title />
          <Row>
            <Kanban.Heading />
            <Kanban.Properties />
          </Row>
        </Kanban.Card>
      </Kanban.Content>
      <Kanban.Toolbar />
      <Kanban.Dialog />
    </>,
  );
  expect(board.presentation).toEqual({
    kind: "kanban",
    layout: ["content", "toolbar", "dialog"],
    card: ["title", { direction: "row", children: ["heading", "properties"] }],
  });
  expect(board).not.toHaveProperty("content");
  const below = parts(
    <>
      <Kanban.Content />
      <Kanban.Toolbar>
        <Kanban.Filters />
        <Kanban.Views />
      </Kanban.Toolbar>
      <Kanban.Dialog />
    </>,
  );
  expect(below.content?.map(({ kind }) => kind)).toEqual(["body", "filters", "views"]);

  expect(() => parts(<Kanban.Content />)).toThrow(
    'Add <Kanban.Toolbar />, <Kanban.Dialog /> to Kanban in view "board", or leave out its parts',
  );
  expect(() =>
    parts(
      <>
        <Kanban.Toolbar>
          <Kanban.Filters />
        </Kanban.Toolbar>
        <Kanban.Content />
        <Kanban.Dialog />
      </>,
    ),
  ).toThrow("Add <Kanban.Views /> to Kanban.Toolbar");
  expect(() =>
    parts(
      <>
        <Kanban.Toolbar>
          <Kanban.Filters />
          <Kanban.Views />
          <Kanban.Filters />
        </Kanban.Toolbar>
        <Kanban.Content />
        <Kanban.Dialog />
      </>,
    ),
  ).toThrow("Use one Kanban.Filters in Kanban.Toolbar");
  expect(() => parts(<Table.Content />)).toThrow("Table.Content cannot be placed in Kanban");
});

test("an action bar turns its actions into tools for the current resource", async () => {
  const [rail] = compose(
    composed("rail", () => (
      <ActionBar orientation="vertical">
        {(_, { renderer }) => (
          <Action id="pen" label="Pen" icon="pen" command={add.ref} selected={renderer.resource?.id === "drawing"} />
        )}
      </ActionBar>
    )),
  );
  if (rail.body.kind !== "actionBar") throw new Error("Expected an action bar");
  expect(rail.body.orientation).toBe("vertical");
  const resource = { type: "drawing", id: "drawing" };
  expect(await rail.body.query({} as never, { renderer: { rendererId: "rail", resource } })).toEqual({
    items: [
      {
        id: "pen",
        label: "Pen",
        icon: "pen",
        selected: true,
        action: { kind: "command", target: { command: add.ref } },
      },
    ],
  });
});

test("a resource kind lists what its resources offer in every menu", () => {
  const when = { metadata: { archived: false } };
  const article = defineResourceKind({ id: "article", label: "Article", actions: [{ command: remove.ref, when }] });
  const sessions = extendResourceKind({ kind: workbenchResourceKinds.session, actions: [{ command: add.ref }] });
  const extension = defineExtension({ commands: [add, remove], resourceKinds: [article, sessions] });
  expect(extension.resourceKinds).toEqual([{ id: "article", label: "Article", ref: article.ref }]);
  expect(extension.resourceActions).toEqual([
    { command: remove.ref, when, resource: article.ref },
    { command: add.ref, resource: workbenchResourceKinds.session },
  ]);
});

test("a table takes its row and selection actions from Action, named after their commands", () => {
  const [table] = compose(
    composed("table", () => (
      <>
        <Table query={query} />
        <Action subject="row" command={remove.ref} icon="trash" destructive />
        <Action subject="rows" command={remove.ref} label="Remove all" />
      </>
    )),
  );
  expect(table.body).toMatchObject({
    rowActions: [{ id: "remove", command: remove.ref, label: "Remove", icon: "trash", destructive: true }],
    selectionMode: "multiple",
    selectionActions: [{ id: "remove", command: remove.ref, label: "Remove all" }],
  });
  expect(() =>
    compose(
      composed("form", () => (
        <>
          <Controls query={() => ({})} />
          <Action subject="row" command={remove.ref} />
        </>
      )),
    ),
  ).toThrow('An action for "row" needs a Table, Kanban or List as the first component of view "form"');
  expect(() =>
    compose(
      composed("board", () => (
        <>
          <Kanban query={query} />
          <Action subject="rows" command={remove.ref} />
        </>
      )),
    ),
  ).toThrow('An action for "rows" needs a Table as the first component of view "board"');
});

test("a panel holds components of its own, or shows a view that exists", () => {
  const views = compose(
    composed("board", () => (
      <>
        <Kanban query={query} />
        <Panel id="links" side="right" title="Links">
          <Table query={query} />
          <Action subject="row" command={remove.ref} />
        </Panel>
        <Panel id="site" side="left">
          <Include view={website} />
        </Panel>
      </>
    )),
  );
  expect(views.map(({ id }) => id)).toEqual(["board", "board.links", "website"]);
  expect(views[0].content).toEqual([
    { kind: "panel", id: "links", side: "right", view: { kind: "view", id: "board.links" } },
    { kind: "panel", id: "site", side: "left", view: website.ref },
    { kind: "body" },
  ]);
  expect(views[1]).toMatchObject({ title: "Links", body: { kind: "dataTable", rowActions: [{ id: "remove" }] } });
  expect(() =>
    compose(
      composed("board", () => (
        <>
          <Kanban query={query} />
          <Panel id="links" side="right">
            <Table query={query} />
          </Panel>
        </>
      )),
    ),
  ).toThrow('Give panel "links" of view "board" a title');
});

test("content after the first follows it on the page and needs an id", () => {
  const [form, links] = compose(
    composed("form", () => (
      <>
        <Controls query={() => ({})} />
        <List id="links" query={query} />
      </>
    )),
  );
  expect(form.content).toEqual([{ kind: "body" }, { kind: "include", view: { kind: "view", id: "form.links" } }]);
  expect(links).toMatchObject({ id: "form.links", body: { kind: "resourceList" } });
  expect(() =>
    compose(
      composed("form", () => (
        <>
          <Controls query={() => ({})} />
          <List query={query} />
        </>
      )),
    ),
  ).toThrow('Give the second List in view "form" an id');
});

test("a webview takes built-in controls by being the content of a composed view", () => {
  const [shell] = compose(
    composed("shell", () => (
      <>
        <Action subject="view" command={add.ref} />
        <Include view={website} />
      </>
    )),
  );
  expect(shell).toMatchObject({ id: "shell", body: website.body });
  expect(shell.content?.map(({ kind }) => kind)).toEqual(["action", "body"]);
});

test("pages can share an included view, which keeps its controls", () => {
  const shared = composed("shared", () => (
    <>
      <Action subject="view" command={add.ref} />
      <Table query={query} />
    </>
  ));
  const withShared = (id: string) =>
    composed(id, () => (
      <>
        <Terminal session={() => ({})} />
        <Include view={shared} />
      </>
    ));
  const views = compose(withShared("one"), withShared("two"), shared);
  expect(views.map(({ id }) => id)).toEqual(["one", "shared", "two"]);
  expect(views[1].content?.map(({ kind }) => kind)).toEqual(["action", "body"]);
});

test("live actions read the current resource and run a command or open a page", async () => {
  const open = { kind: "view", view: page.ref } as never;
  const [view] = compose(
    composed("live", () => (
      <>
        <Live refreshEvents={["acme.changed"]}>
          {async (_, { renderer }) => (
            <>
              <Action command={remove.ref} params={{ rowId: "a" }} icon="trash" />
              <Section id="links" label="Links">
                <Action open={open} label={renderer.resource?.id} selected />
              </Section>
              <Action command={add.ref} disabled />
            </>
          )}
        </Live>
        <Terminal session={() => ({})} />
      </>
    )),
  );
  const [live] = view.content ?? [];
  if (live.kind !== "live") throw new Error("Expected Live first");
  expect(live.refreshEvents).toEqual(["acme.changed"]);
  const snapshot = await live.query?.({} as never, {
    renderer: { rendererId: "live", resource: { type: "note", id: "clicked" } },
  });
  expect(snapshot?.content).toEqual([
    {
      id: "loose-actions",
      rows: [
        {
          id: "remove",
          label: "Remove",
          icon: "trash",
          action: { kind: "command", target: { command: remove.ref, params: { rowId: "a" } } },
        },
        { id: "add", label: "Add item", disabled: true, action: { kind: "command", target: { command: add.ref } } },
      ],
    },
    { id: "links", label: "Links", rows: [{ id: "action-0", label: "clicked", selected: true, action: open }] },
  ]);
});

test("a layout that cannot be shown names the view and the way out", () => {
  const Wrapper = () => <Kanban query={query} />;
  const failure = (nodes: ReactNode) => () => compose(composed("board", () => nodes));
  expect(failure(null)).toThrow('View "board" needs content');
  expect(failure(<div />)).toThrow("Use a webview for your own HTML");
  expect(failure(<Wrapper />)).toThrow("Wrapper is not a built-in component");
  expect(failure("Hello")).toThrow('Text "Hello" cannot be placed in view "board"');
  expect(failure(<Section id="loose" />)).toThrow('Section cannot be placed in view "board"');
  expect(
    failure(
      <>
        <Activity />
        <Activity />
        <Kanban query={query} />
      </>,
    ),
  ).toThrow('Use one Activity in view "board"');
  const article = { kind: "resource-kind", id: "article" } as never;
  expect(failure(<Action subject={article} command={add.ref} />)).toThrow("Declare the actions of a resource on its");
  const hook = () => compose(composed("hook", () => Reflect.apply(useState, undefined, [0])));
  expect(hook).toThrow("cannot use React hooks. Use a webview");
});

test("views cannot include themselves or share an id", () => {
  const loop: DefinedView = composed("loop", () => <Include view={loop} />);
  expect(() => compose(loop)).toThrow('View "loop" includes itself');
  expect(() =>
    compose(
      page,
      composed("page", () => <Kanban query={query} />),
    ),
  ).toThrow('Two views use the id "page"');
});

test("a property that an action cannot use in its place is an error", async () => {
  const failure = (nodes: ReactNode) => () => compose(composed("board", () => nodes));
  const beside = (action: ReactNode) => failure([action, <Table key="table" query={query} />]);
  const when = { metadata: { archived: false } };
  expect(beside(<Action key="a" subject="view" command={add.ref} {...{ params: { a: 1 } }} />)).toThrow(
    'An action in view "board" cannot have "params". Put an action with params, open or selected inside Live',
  );
  expect(beside(<Action key="a" label="Docs" open={{ kind: "href", href: "https://example.com" }} />)).toThrow(
    'cannot have "open"',
  );
  for (const subject of ["row", "rows"] as const)
    expect(beside(<Action key="a" subject={subject} command={add.ref} when={when} />)).toThrow(
      `An action for "${subject}" in view "board" cannot have "when"`,
    );
  expect(beside(<Action key="a" subject="row" command={add.ref} when={undefined} />)).not.toThrow();
  const [view] = compose(
    composed("live", () => [
      <Live key="live">{() => <Action subject="view" command={add.ref} when={when} />}</Live>,
      <Table key="table" query={query} />,
    ]),
  );
  const [live] = view.content ?? [];
  if (live.kind !== "live") throw new Error("Expected Live first");
  await expect(Promise.resolve(live.query?.({} as never, {} as never))).rejects.toThrow(
    'An action in Live cannot have "subject"',
  );
});

test("actions that share a command need ids of their own", async () => {
  const tools = (withIds: boolean) =>
    ["pen", "move"].map((tool) => (
      <Action key={tool} id={withIds ? tool : undefined} label={tool} command={add.ref} params={{ tool }} />
    ));
  const [bar] = compose(composed("tools", () => <ActionBar>{() => tools(false)}</ActionBar>));
  const [live] = compose(
    composed("live", () => [
      <Live key="live">{() => <Section id="tools">{tools(false)}</Section>}</Live>,
      <Table key="table" query={query} />,
    ]),
  );
  const [named] = compose(composed("named", () => <ActionBar>{() => tools(true)}</ActionBar>));
  const read = async (view: typeof bar) => {
    const [first] = view.content ?? [];
    const source = first?.kind === "live" ? first : (view.body as { query?: unknown });
    return (source.query as (...args: unknown[]) => Promise<{ items?: { id: string }[] }>)({}, {});
  };
  const problem = 'have the id "add". Give each an id of its own';
  await expect(read(bar)).rejects.toThrow(`Two actions in ActionBar ${problem}`);
  await expect(read(live)).rejects.toThrow(`Two actions in Section ${problem}`);
  const [repeated] = compose(
    composed("repeated", () => [
      <Live key="live">{() => [<Section key="a" id="a" />, <Section key="b" id="a" />]}</Live>,
      <Table key="table" query={query} />,
    ]),
  );
  await expect(read(repeated)).rejects.toThrow('Two sections in Live have the id "a"');
  expect((await read(named)).items?.map(({ id }) => id)).toEqual(["pen", "move"]);
});
