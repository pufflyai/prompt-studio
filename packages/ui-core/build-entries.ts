import manifest from "./package.json";

export const entries = [
  "components.ts",
  "theme.ts",
  "runtime.ts",
  "collection-action-bar.tsx",
  "data-table.ts",
  "dashboard-renderer.tsx",
  "kanban-renderer.ts",
  "timeline.tsx",
  "calendar.tsx",
  "icons.tsx",
  "visualizations.ts",
  "rich-text.tsx",
  "rich-text-view.tsx",
  "canvas.tsx",
  "code-editor.tsx",
  "workflow.tsx",
  "workbench.ts",
  "mermaid.tsx",
  "terminal.ts",
  "parameter-form.tsx",
  "collaborative-markdown.tsx",
];
export const external = [...Object.keys(manifest.peerDependencies), ...Object.keys(manifest.dependencies)];
