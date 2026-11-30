# Home

The default project home page is provided by `pstdio.home`. It shows a welcome message, up to five recently opened resources, prompt ideas, and setup recovery. It reads project data through the public SDK without storing a second copy.

Home contributes an ordinary `home` page and webview with a Go → H action. Prompt Studio configures this page directly as its project default. The shell owns project-root URLs, saved destinations and tool search. If Home is disabled or uninstalled, the dashboard uses its existing empty-panel UI. Sessions and workspaces remain available.

Home uses `repo` scope. Project setup copies its source into `<project>/.pstdio/extensions/pstdio-home/`. Users and agents can customize `src/view.tsx` or its components in that folder and commit the changes with the project. Normal extension source watching and reload apply those edits only to that project's Home. Repeating setup preserves the existing folder and its customizations.

Existing projects can install Home through the ordinary Extensions panel. If a project already uses another Home source, select its project-local copy using the existing extension source controls.

Recent uses the host’s project-scoped navigation history through `workbenchCommands.recentResources`. Opening a resource promotes it; edits alone do not. The host retains destinations in local project preferences and uses live built-in resource metadata and the last-seen presentation refreshed by extension views. Sessions use the shared status indicator; other resources use their own icons. Home appears first in the default navigation header; saved navigation customization takes precedence.

The Canvas baseline is `src/components/home.canvas.tsx`: `Default`, `SetupDidNotFinish`, and `NoRecentResources`.

Home pins published SDK and UI versions in `package.json` and includes a standalone `bun.lock`. Its public API prerequisite landed in [PR #1687](https://github.com/pufflyai/prompt-studio/pull/1687). Dependency updates must use real published versions and regenerate the extension lockfile through the [supported release workflow](../../documentation/guides/development/0014-sdk-ui-previews.md).

## Customize Home

Choose **Release checklist** or **Virtual office** and select **Build this!** to start a project session and open its conversation in Side. Their example screenshots load from hosted assets and follow the workbench’s light or dark theme.

Choose the question-mark card, **Something different**, and select **Get ideas** to ask an agent to inspect the project and suggest ways to transform Home. The agent proposes useful and imaginative directions and waits for your choice before making changes.

Recently Used appears below the ideas when it has entries. Open a new conversation from **Sessions** or the chat bubble. Open **Agent quotas** from the main project navigation to check provider usage.

*Updated at: 2026-11-26*
