// These production consumers exercise the current public SDK and UI artifacts.
export const uiFixtureExtensions = [
  "canvas",
  "github",
  "pstdio-session-browser",
  "pstdio-agent-quotas",
  "pstdio-artifacts",
  "pstdio-cloud",
  "pstdio-home",
  "pstdio-notes",
  "pstdio-skill-browser",
  "pstdio-skills",
  "pstdio-performance",
  "pstdio-planner",
  "pstdio-workspaces",
  "pstdio-terminal",
];
export const fixtureExtensionsForRunner = (runner: string) =>
  ["app", "packaged-cli", "packaged-browser"].includes(runner) ? uiFixtureExtensions : [];
