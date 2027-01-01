import { resolve } from "node:path";
export const hostFixtureSources = {
  download: resolve(import.meta.dirname, "file-download"),
  harness: resolve(import.meta.dirname, "../../../workbench-fixture"),
  webview: resolve(import.meta.dirname, "../../../workbench-fixture/fixtures/webview-host"),
  commandObserver: resolve(import.meta.dirname, "command-observer"),
  backgroundWebview: resolve(import.meta.dirname, "background-webview"),
  panels: resolve(import.meta.dirname, "panel-views"),
  automation: resolve(import.meta.dirname, "automation"),
  mode: resolve(import.meta.dirname, "mode"),
  menu: resolve(import.meta.dirname, "menu"),
  document: resolve(import.meta.dirname, "document"),
  agentProfiles: resolve(import.meta.dirname, "../../../../extensions/pstdio-agent-profiles"),
  settings: resolve(import.meta.dirname, "settings"),
};
