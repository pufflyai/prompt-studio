import type { WorkbenchModuleContribution } from "pstdio-dashboard/workbench-source/model/index.ts";
import {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "pstdio-dashboard/workbench-source/public/react.ts";
import { CustomSettingsPanel } from "./components/custom-settings-panel";
import { SettingsLauncher } from "./components/settings-launcher";
import { SnippetEditor } from "./components/snippet-editor";
import { type DemoSnippet, demoPreferenceSchema, demoSnippets } from "./demo-settings";

const DEMO_PROJECT_ID = "demo-project";
const LAUNCHER_WIDGET_ID = "onboarding.settings.launcher";
const LAB_SETTINGS_VIEW_ID = "onboarding.settings.lab";
const SNIPPET_SETTINGS_VIEW_ID = "onboarding.settings.snippet";
// Shows how a module adds settings entries: declare a preference schema + sections,
// then register panels (schema, custom, collection). The unified surface module
// renders the tree + dispatching panel + presenter — no per-page wiring.
export const createSettingsModule = (): WorkbenchModuleContribution => ({
  id: "onboarding.settings",
  activate(ctx) {
    ctx.preferences.registerSchema(demoPreferenceSchema);
    ctx.settings.registerSection({ id: "workbench", title: "Workbench", order: 10 });
    ctx.settings.registerSection({ id: "extensions", title: "Extensions", order: 20 });
    ctx.views.registerView({
      id: LAB_SETTINGS_VIEW_ID,
      title: "Lab settings",
      body: { kind: "react", render: () => <CustomSettingsPanel /> },
    });
    ctx.views.registerView({
      id: SNIPPET_SETTINGS_VIEW_ID,
      title: "Snippet settings",
      body: {
        kind: "react",
        render: (input) => {
          const panelId = input.instance.resource?.metadata?.panelId;
          const itemId = input.instance.resource?.metadata?.itemId;
          const snippet =
            typeof panelId === "string" && typeof itemId === "string"
              ? (input.workbench.settings.getCollectionItem(panelId, itemId) as DemoSnippet | undefined)
              : undefined;
          return snippet ? <SnippetEditor snippet={snippet} /> : null;
        },
      },
    });
    // Schema page (global, live save) — controls auto-generated from the schema.
    ctx.settings.registerPanel({
      kind: "schema",
      id: "appearance",
      title: "Appearance",
      section: "workbench",
      scope: "global",
      icon: "Palette",
      description: "Theme and density — saved per user, applied live.",
      preferences: [
        { name: "demo.appearance.theme", label: "Theme" },
        { name: "demo.appearance.density", label: "Density" },
        { name: "demo.appearance.badges", label: "Sidenav badges" },
      ],
    });
    // Schema page (project-scoped, explicit Save/Discard).
    ctx.settings.registerPanel({
      kind: "schema",
      id: "editor",
      title: "Editor",
      section: "workbench",
      scope: "project",
      icon: "PencilRuler",
      description: "Project-scoped editing preferences — staged behind Save.",
      save: "apply",
      preferences: [
        { name: "demo.editor.fontSize", label: "Font size" },
        { name: "demo.editor.wordWrap", label: "Word wrap" },
        { name: "demo.editor.rulers", label: "Rulers" },
      ],
    });
    // Custom page — the contributor renders its own component.
    ctx.settings.registerPanel({
      kind: "view",
      id: "lab",
      title: "Lab",
      section: "extensions",
      scope: "global",
      icon: "FlaskConical",
      viewId: LAB_SETTINGS_VIEW_ID,
    });
    // Collection — per-item nodes grouped by category, each opening an item editor.
    ctx.settings.registerPanel({
      kind: "collection",
      viewId: SNIPPET_SETTINGS_VIEW_ID,
      id: "snippets",
      title: "Snippets",
      section: "extensions",
      scope: "project",
      icon: "Code",
      items: () => demoSnippets.list(),
      itemId: (item) => item.id,
      itemLabel: (item) => item.name,
      groupBy: { key: (item) => item.category, order: ["Prose", "Code"], label: (key) => key },
      actions: [
        {
          id: "create",
          label: "Create snippet",
          icon: "Plus",
          run: () => {
            demoSnippets.create();
            ctx.settings.refresh();
          },
        },
      ],
    });
    // The unified surface renders everything above. Project entries appear because we
    // resolve a project scope id here.
    const surface = createWorkbenchSettingsModule({
      resolveScopeId: (scope) => (scope === "project" ? DEMO_PROJECT_ID : undefined),
    }).activate(ctx);
    // The surface is a modal overlay; closing it would leave the lesson blank. A main-region
    // landing widget keeps a way back in by re-running the built-in open command.
    ctx.views.registerView({
      id: LAUNCHER_WIDGET_ID,
      title: "Settings",
      body: { kind: "react", render: (input) => <SettingsLauncher input={input} /> },
    });
    ctx.shellPlacements.registerPlacement({
      id: LAUNCHER_WIDGET_ID,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: LAUNCHER_WIDGET_ID,
        },
      },
      region: "main",
    });
    // Open the overlay so the lesson shows the surface immediately.
    void ctx.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "appearance" });
    return surface;
  },
});
