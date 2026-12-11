import { createWebviewClient } from "@pstdio/sdk/extensions";
import type { ReactNode } from "react";
import { CloudContext } from "../../src/cloud-context";
import type { cloudCommands } from "../../src/project-state";

export const members = [
  { userId: "alex", name: "Alex Morgan", handle: "alexmorgan", role: "owner" },
  { userId: "morgan", name: "Morgan Lee", handle: "morganlee", role: "member" },
  { userId: "lana", name: "Lana Steiner", handle: "lanasteiner", role: "member" },
  { userId: "sofia", name: "Sofia Davis", handle: "sofiadavis", role: "member" },
  { userId: "drew", name: "Drew Cano", handle: "drewcano", role: "member" },
];
export type Person = (typeof members)[number];
export const projects = [
  { id: "launch", name: "Product launch", userIds: ["alex", "morgan", "lana"] },
  { id: "research", name: "Research", userIds: ["alex", "sofia"] },
  { id: "website", name: "Website", userIds: ["alex", "drew"] },
];
export const extensions = [
  {
    id: "pstdio.notes",
    name: "Notes",
    description: "Write and share notes.",
    publisher: "Prompt Studio",
    version: "0.48.0",
    icon: "notebook-pen",
  },
  {
    id: "pstdio.planner",
    name: "Planner",
    description: "Plan work and track tickets.",
    publisher: "Prompt Studio",
    version: "0.48.0",
    icon: "list-checks",
  },
  {
    id: "pstdio.files",
    name: "Files",
    description: "Browse and edit project files.",
    publisher: "Prompt Studio",
    version: "0.48.0",
    icon: "folder",
  },
];

// Every action in the proposal stays in React state. Even accidental API calls fail closed.
const client = createWebviewClient<typeof cloudCommands>({
  extensionId: "pstdio.cloud",
  call: async () => {
    throw new Error("Synthetic Canvas: no host requests");
  },
  onEvent: () => () => {},
});
export const ProposalContext = ({ children }: { children: ReactNode }) => (
  <CloudContext
    value={{
      client,
      t: (_key, fallback = _key, values) =>
        fallback.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(values?.[name] ?? name)),
    }}
  >
    {children}
  </CloudContext>
);
