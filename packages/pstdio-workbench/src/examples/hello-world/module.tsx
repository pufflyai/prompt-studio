import {
  headerTrailingMenuPath,
  type WorkbenchModuleContribution,
} from "pstdio-dashboard/workbench-source/model/index.ts";

const emptyMainViewId = "hello-world.empty-main";
const welcomeWidgetId = "hello-world.welcome";
const openWelcomeCommandId = "hello-world.openWelcome";
const mainHeaderTrailingMenuPath = headerTrailingMenuPath("main");
const ExamplePanel = (props: { title: string; description: string }) => {
  const { title, description } = props;
  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>{title}</h1>
      <p>{description}</p>
    </div>
  );
};
export const createHelloWorldModule = (): WorkbenchModuleContribution => ({
  id: "hello-world",
  activate(ctx) {
    ctx.views.registerView({
      id: welcomeWidgetId,
      title: "Welcome",
      body: {
        kind: "react",
        render: () => (
          <ExamplePanel title="Hello world" description="A workbench module rendered into the main region." />
        ),
      },
    });
    ctx.shellPlacements.registerPlacement({
      id: welcomeWidgetId,
      item: {
        kind: "view",
        presence: "closed",
        view: {
          kind: "view",
          id: welcomeWidgetId,
        },
      },
      region: "main",
    });
    ctx.views.registerView({
      id: emptyMainViewId,
      title: "Empty main",
      body: {
        kind: "react",
        render: () => <ExamplePanel title="Nothing open" description="Open a widget to get started." />,
      },
    });
    ctx.placeholders.registerPlaceholder({
      id: emptyMainViewId,
      viewId: emptyMainViewId,
      region: "main",
    });
    ctx.commands.registerCommand(
      {
        id: openWelcomeCommandId,
        label: "Open tab",
        category: "Hello world",
        icon: "plus",
      },
      {
        execute: () => ctx.navigation.openPanel({ panel: { kind: "shell-placement", id: welcomeWidgetId } }),
      },
    );
    ctx.layout.registerMenuItem(mainHeaderTrailingMenuPath, {
      commandId: openWelcomeCommandId,
      group: "primary",
      order: 10,
    });
  },
});
