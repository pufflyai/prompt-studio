// Synthetic public inventory metadata keeps Canvas independent of host/network state.
export const previewPacks = {
  coding: [
    "pstdio.workspaces",
    "pstdio.pstdio-terminal",
    "pstdio.planner",
    "pstdio.reports",
    "pstdio.artifacts",
    "pstdio.pstdio-skill-browser",
    "pstdio.base-themes",
  ],
  planning: ["pstdio.planner", "pstdio.notes", "pstdio.reports", "pstdio.base-themes"],
};

export const previewExtensions = [
  {
    installName: "pstdio-terminal",
    extensionId: "pstdio.pstdio-terminal",
    displayName: "Terminal",
    icon: "square-terminal",
  },
  { installName: "home", extensionId: "pstdio.home", displayName: "Home", icon: "house" },
  {
    installName: "session-browser",
    extensionId: "pstdio.session-browser",
    displayName: "Sessions",
    icon: "messages-circle",
  },
  {
    installName: "onboarding",
    extensionId: "pstdio.onboarding",
    displayName: "Onboarding",
    icon: "Sparkles",
  },
  {
    installName: "workspaces",
    extensionId: "pstdio.workspaces",
    displayName: "Workspaces",
    icon: "folder-git-2",
  },
  {
    installName: "base-themes",
    extensionId: "pstdio.base-themes",
    displayName: "Themes",
    icon: "Palette",
  },
  {
    installName: "skills",
    extensionId: "pstdio.skills",
    displayName: "Prompt Studio Skills",
    icon: "BookOpen",
  },
  {
    installName: "planner",
    extensionId: "pstdio.planner",
    displayName: "Project Planner",
    icon: "Kanban",
  },
  {
    installName: "pstdio-skill-browser",
    extensionId: "pstdio.pstdio-skill-browser",
    displayName: "Skill Browser",
    icon: "sparkles",
  },
  {
    installName: "reports",
    extensionId: "pstdio.reports",
    displayName: "Agent Reports",
    icon: "FileChartColumn",
  },
  {
    installName: "artifacts",
    extensionId: "pstdio.artifacts",
    displayName: "Artifacts",
    icon: "AppWindow",
  },
  { installName: "notes", extensionId: "pstdio.notes", displayName: "Notes", icon: "NotebookPen" },
  {
    installName: "code",
    extensionId: "pstdio.code",
    displayName: "Code",
    extensionPack: previewPacks.coding,
    icon: "Package",
  },
  {
    installName: "planning",
    extensionId: "pstdio.planning",
    displayName: "Planning",
    extensionPack: previewPacks.planning,
    icon: "Package",
  },
];
