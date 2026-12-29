import { expect, test } from "bun:test";
import type { ReactNode } from "react";
import { Action, Activity, Controls, Include, Live, Panel, Tab, Table, Tabs, Terminal } from "./components";
import { type DefinedView, defineCommand, defineExtension, defineView, packageAsset, type ViewLayout } from "./index";

const refresh = defineCommand({ id: "refresh", title: "Refresh", async run() {} });
const composed = (id: string, render: () => ReactNode) =>
  defineView({ id, title: id, body: { kind: "composed", render: () => render() as ViewLayout } });
const compose = (...views: DefinedView[]) => defineExtension({ commands: [refresh], views }).views;
const logs = defineView({
  id: "logs",
  title: "Logs",
  body: { kind: "webview", entry: packageAsset("./logs.tsx", import.meta.url) },
});
const table = <Table columns={[]} query={() => ({ rows: [] })} />;
const sections = composed("sections", () => (
  <Tabs>
    <Tab id="logs" title="Logs">
      <Include view={logs} />
    </Tab>
  </Tabs>
));

test("tabs become views, and a tab that only includes a view shows that view", () => {
  const [cloud, workspaces, files, included] = compose(
    composed("cloud", () => (
      <>
        <Action subject="view" command={refresh.ref} />
        <Live>{() => <Action label="Refresh" command={refresh.ref} />}</Live>
        <Tabs default="logs">
          <Tab id="workspaces" title="Workspaces" icon="box">
            {table}
            <Action subject="view" command={refresh.ref} />
            <Panel id="files" side="right" title="Files">
              <Controls query={() => ({ values: {} })} />
            </Panel>
          </Tab>
          <Tab id="logs" title="Machine logs">
            <Include view={logs} />
          </Tab>
        </Tabs>
        <Panel id="details" side="right">
          <Include view={logs} />
        </Panel>
      </>
    )),
  );
  expect(cloud.body).toEqual({
    kind: "tabs",
    default: "logs",
    tabs: [
      { id: "workspaces", title: "Workspaces", icon: "box", view: { kind: "view", id: "cloud.tab.workspaces" } },
      { id: "logs", title: "Machine logs", view: logs.ref },
    ],
  });
  expect(cloud.content?.map(({ kind }) => kind)).toEqual(["action", "live", "panel", "body"]);
  expect(workspaces).toMatchObject({ id: "cloud.tab.workspaces", title: "Workspaces", body: { kind: "dataTable" } });
  expect(workspaces.content?.map(({ kind }) => kind)).toEqual(["action", "panel", "body"]);
  expect(files.id).toBe("cloud.tab.workspaces.files");
  expect(included.id).toBe("logs");
});

test("a section and a panel beside it can use the same id", () => {
  const views = compose(
    composed("parcels", () => (
      <>
        <Tabs>
          <Tab id="routes" title="Routes">
            {table}
          </Tab>
        </Tabs>
        <Panel id="routes" side="right" title="Routes">
          {table}
        </Panel>
      </>
    )),
  );
  expect(views.map(({ id }) => id)).toEqual(["parcels", "parcels.tab.routes", "parcels.routes"]);
});

test("a page can include a view with tabs as its only content", () => {
  const [page] = compose(composed("page", () => <Include view={sections} />));
  expect(page.body).toEqual({ kind: "tabs", tabs: [{ id: "logs", title: "Logs", view: logs.ref }] });
});

const terminal = <Terminal session={() => ({})} />;
const tab = (id: string) => (
  <Tab id={id} title="One">
    {terminal}
  </Tab>
);
test.each<[string, () => ReactNode, string]>([
  ["other content inside Tabs", () => <Tabs>{terminal}</Tabs>, "Terminal cannot be placed in Tabs of"],
  ["no Tab", () => <Tabs>{null}</Tabs>, "need at least one Tab"],
  ["the same id twice", () => <Tabs>{[tab("one"), tab("one")]}</Tabs>, 'use the id "one"'],
  ["no id", () => <Tabs>{tab("")}</Tabs>, "an id"],
  ["an unknown default", () => <Tabs default="two">{tab("one")}</Tabs>, 'open "two" first'],
  [
    "Tabs inside a Tab",
    () => (
      <Tabs>
        <Tab id="one" title="One">
          <Tabs>{tab("two")}</Tabs>
        </Tab>
      </Tabs>
    ),
    'Tabs cannot be placed in tab "one"',
  ],
  [
    "included Tabs inside a Tab",
    () => (
      <Tabs>
        <Tab id="one" title="One">
          <Include view={sections} />
        </Tab>
      </Tabs>
    ),
    'Tabs cannot be placed in tab "one"',
  ],
  ["two Tabs", () => [<Tabs key="1">{tab("one")}</Tabs>, <Tabs key="2">{tab("two")}</Tabs>], "the only content"],
  ["content before Tabs", () => [table, <Tabs key="1">{tab("one")}</Tabs>], "the only content"],
  ["content after Tabs", () => [<Tabs key="1">{tab("one")}</Tabs>, <Activity key="2" />], "the only content"],
  ["content before included Tabs", () => [table, <Include key="1" view={sections} />], "the only content"],
  ["a Tab outside Tabs", () => tab("one"), "Tab cannot be placed in view"],
])("%s is an error", (_name, render, message) => {
  expect(() => compose(composed("cloud", render))).toThrow(message);
});
