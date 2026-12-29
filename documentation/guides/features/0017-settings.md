# Settings

Each tool gets a settings page without building one.

## What settings give you

Prompt Studio keeps the settings of the app and of every tool in one place. A tool declares its settings, and Prompt Studio draws the fields, saves the values, and shows them on the tool's page. Tool authors do not build a settings screen, and you do not look for one in each tool.

Each setting has a scope that decides where its value is stored:

- **project**: one value per project. Two projects can use the same tool in different ways.
- **global**: one value for the installed extension, shared by all projects.
- **device**: one value for this computer. It is shared by all projects on the device and never added to synced project data.

## Use settings in Prompt Studio

Open **Settings** from the footer of the sidebar, or press **Mod+,** (Cmd+, on macOS, Ctrl+, elsewhere). Settings has these groups:

- **Workbench** holds app settings such as **Runtime**, with the project's default harness and model, and **Appearance**, where you choose the theme.
- **Project** holds settings for the current project, such as **Project folder**, **Automations** and **Templates**.
- **Extensions** lists enabled tools that have settings. Expand a tool to see its pages.
- **Cloud** holds account and sync settings. **Teams** appears when the Cloud extension and the Teams flag are both enabled.

## Scheduled automations

Open **Settings → Project → Automations** to see scheduled tasks grouped by extension. Each switch saves immediately for this project. Turning a schedule off keeps the rest of the extension available.

## Feature flags

With **Prompt Studio Dev** enabled, select **Flags** in the status bar. Turn on **Teams** or **Managed Extensions**. **Teams** adds [sign-in, sharing and teams](../concepts/0007-cloud-sync.md#share-a-project-from-the-status-bar) to the status bar and groups the project picker by team. Enable both **Teams** and **Managed Extensions** to see the policy tab under **Settings → Cloud → Teams**. Hiding the tab leaves existing team requirements in force. Each flag starts off and applies to all projects on this installation. You can also read and update the flags with `GET /v1/settings` and `PATCH /v1/settings` using `teams_enabled` and `managed_extensions_enabled`.

## Extension settings

Choose **Settings → Extensions** and select a tool. For example, expand **Project Planner** to change its workflow, ticket statuses, tags or milestones. You can also choose **Configure** on the tool’s page in **Extensions**. Closing Settings returns to that page.

Generated fields save as you edit them. A custom editor can offer **Save** and **Reset** for changes you want to make together.

## Add settings to your tool

Declare settings in `defineExtension({ settings })`. Each property has a `type`, a `scope`, a `default`, and a `title`. This setting is simplified from the Codex harness:

```ts
settings: {
  properties: {
    restartAfterQuotaReset: {
      type: "boolean",
      scope: "device",
      default: false,
      title: "Restart after quota reset",
    },
  },
},
```

The shared Settings overlay shows a field for each `boolean`, `number`, and `string` setting. A `string` setting can offer fixed choices with `enum`, or load them from a command with `options`.

Commands read and write values with `ctx.settings.all()`, `get(key)`, `set(key, value)`, and `delete(key)`. Deleting a value restores its default. Webviews use the same methods on `client.settings` and declare the matching `extension.settings.*` capabilities.

For arrays, objects or custom controls, contribute a view with `defineSettingsPanel`. Use `workbenchSlots.extensionSettings` or `workbenchSlots.projectSettings` for project panels and `workbenchSlots.globalSettings` for app-wide panels. Set `settingKeys` on a panel to list the properties it edits. Prompt Studio generates fields for the remaining scalar properties.

## Learn more

- [Settings](../../references/extensions/0004-contribution-api.md#settings) covers setting types, `enum`, `options`, and settings panels.
- [App-wide settings](../../references/extensions/0004-contribution-api.md#app-wide-settings) explains scopes and `ctx.settings`.
- [Extension management](0015-extension-management.md) shows where each tool's page lives.

*Updated at: 2026-11-22*
