import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { HermesSessionItem } from "./page/types";
import { hermesProfile, localServer } from "./profile";

const HERMES_HARNESS_ID = "pstdio.harness-hermes.harness.hermes";
const RUNNING = new Set(["in_progress", "queued"]);

/** Prompt Studio sessions on the Hermes harness, newest activity first. */
async function promptStudioSessions(ctx: ExtensionContextBase): Promise<HermesSessionItem[]> {
  const page = await ctx.sessions.query({ agent: HERMES_HARNESS_ID, orderBy: "lastActivity", limit: 50 });
  return page.items.map((session) => ({
    id: `pstdio:${session.id}`,
    title: session.title || "Session",
    source: "prompt-studio" as const,
    updatedAt: session.lastRequestEnded ?? session.updatedAt,
    running: RUNNING.has(session.status),
    sessionId: session.id,
  }));
}

const SOURCES: Record<string, HermesSessionItem["source"]> = {
  slack: "slack",
  cron: "scheduled",
  webhook: "event",
};

interface HermesApiSession {
  id: string;
  source?: string;
  title?: string | null;
  preview?: string | null;
  started_at?: number | string;
  last_active?: number | string;
  ended_at?: number | string | null;
}

const iso = (value: number | string | undefined | null) =>
  typeof value === "number" ? new Date(value * 1000).toISOString() : (value ?? new Date(0).toISOString());

/**
 * Hermes's own conversations (Slack, scheduled checks, events, Activity threads) from its API. Turns
 * Prompt Studio runs through the API server are already listed as Prompt Studio sessions.
 */
async function hermesNativeSessions(ctx: ExtensionContextBase): Promise<HermesSessionItem[]> {
  const server = await localServer(hermesProfile(ctx.projectId));
  if (!server) return [];
  const origin = server.baseUrl.replace(/\/v1$/, "");
  const response = await fetch(`${origin}/api/sessions?limit=50`, {
    headers: { Authorization: `Bearer ${server.apiKey}` },
    signal: AbortSignal.timeout(3000),
  }).catch(() => undefined);
  if (!response?.ok) return [];
  const body = (await response.json()) as { data?: HermesApiSession[] };
  return (body.data ?? []).flatMap((session) => {
    const activityThread =
      session.id.startsWith(`pstdio-${ctx.projectId}-activity-`) || session.id.startsWith("pstdio-activity-");
    if (session.source === "api_server" && !activityThread) return [];
    const source = activityThread ? "activity" : (SOURCES[session.source ?? ""] ?? "other");
    return [
      {
        id: `hermes:${session.id}`,
        title: (session.title || session.preview || "Conversation").slice(0, 120),
        source,
        updatedAt: iso(session.last_active ?? session.started_at),
        // Chat sessions (Slack, Activity threads) never formally end; count recent activity as running.
        running: !session.ended_at && Date.now() - Date.parse(iso(session.last_active)) < 2 * 60_000,
      },
    ];
  });
}

/** Every conversation the project's Hermes had, from Prompt Studio and from its own entry points. */
export async function readHermesSessions(ctx: ExtensionContextBase, local: boolean): Promise<HermesSessionItem[]> {
  const [own, native] = await Promise.all([
    promptStudioSessions(ctx),
    local ? hermesNativeSessions(ctx).catch(() => []) : [],
  ]);
  return [...own, ...native].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
