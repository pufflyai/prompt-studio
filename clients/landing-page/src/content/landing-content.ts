import type { LucideIcon } from "lucide-react";
import { BadgeCheck, LayoutGrid, Map as MapIcon, PanelsTopLeft, Sparkles } from "lucide-react";
import { siteMetadata } from "../config/site-metadata";

export const SITE_LINKS = {
  github: siteMetadata.repositoryUrl,
  issues: `${siteMetadata.repositoryUrl}/issues`,
  discord: "https://discord.gg/3RxwUEk8fW",
  installCli: "/docs/guides/getting-started/install/#install-only-the-command-line-tool",
  harnessClaudeCode: "/docs/extensions/claude-code/",
  harnessCodex: "/docs/extensions/codex/",
  harnessOpenCode: "/docs/extensions/opencode/",
};

/** What the workbench main area renders for a page. */
export type LandingView =
  | "start"
  | "what-is-prompt-studio"
  | "examples"
  | "roadmap"
  | "features"
  | "legal"
  | "docs"
  | "doc"
  | "blog"
  | "post";

/** Views the Prompt Studio sidebar lists, in order. */
export type SidebarView = "start" | "what-is-prompt-studio" | "examples" | "features" | "roadmap";

export interface ViewMeta {
  label: string;
  icon: LucideIcon;
}

export const VIEW_META: Record<SidebarView, ViewMeta> = {
  start: { label: "Home", icon: Sparkles },
  "what-is-prompt-studio": { label: "What is Prompt Studio", icon: BadgeCheck },
  examples: { label: "Examples", icon: PanelsTopLeft },
  roadmap: { label: "Product roadmap", icon: MapIcon },
  features: { label: "Features", icon: LayoutGrid },
};

export const SIDEBAR_VIEWS: SidebarView[] = ["start", "what-is-prompt-studio", "examples", "features", "roadmap"];
