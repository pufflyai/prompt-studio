// Run milestone commands from the settings view.
import { createWebviewClient, type GuestHost } from "@pstdio/sdk/extensions";
import type { commands } from "./commands";

export const createMilestoneClient = (host: GuestHost) => createWebviewClient<typeof commands>(host);

export type MilestoneClient = ReturnType<typeof createMilestoneClient>;
