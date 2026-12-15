import { readFileSync } from "node:fs";
import {
  focusCount,
  focusFilter,
  focusViewTitle,
  stressTicketCount,
  stressTicketInput,
  stressTicketsInOrder,
  trackNames,
} from "./planner-stress-data";

interface Connection {
  apiPort: number;
  apiToken: string;
  dashboardUrl: string;
}

type Execute = <T>(command: string, params?: Record<string, unknown>) => Promise<T>;
interface Ticket {
  id: string;
  title: string;
}
interface Tag {
  id: string;
  name: string;
  options: { id: string; name: string }[];
}

async function seedPlannerStress(execute: Execute, progress: (count: number) => void) {
  const existing: Ticket[] = [];
  let cursor: string | undefined;
  do {
    const page = await execute<{ tickets: { shorthand: string; title: string }[]; cursor: string | null }>(
      "list-tickets",
      { limit: 100, cursor },
    );
    // Public list rows expose shorthands, which create-ticket accepts as dependency references.
    existing.push(...page.tickets.map(({ shorthand, title }) => ({ id: shorthand, title })));
    cursor = page.cursor ?? undefined;
  } while (cursor);
  const tickets = stressTicketsInOrder(existing);
  const { tags } = await execute<{ tags: Tag[] }>("ticket-tag.read");
  const grouping =
    tags.find((tag) => tag.name === "Track") ??
    (await execute<Tag>("ticket-tag.create", { name: "Track", type: "single_select" }));
  const tracks: string[] = [];
  for (const name of trackNames) {
    const existing = grouping.options.find((option) => option.name === name);
    const track = existing ?? (await execute<{ id: string }>("ticket-tag.create-option", { tagId: grouping.id, name }));
    tracks.push(track.id);
  }
  progress(tickets.length);
  for (let index = tickets.length; index < stressTicketCount; index++) {
    tickets.push(await execute<Ticket>("create-ticket", stressTicketInput(index, tickets, tracks)));
    if (tickets.length % 100 === 0) progress(tickets.length);
  }
  const { views } = await execute<{ views: { id: string; title: string }[] }>("timeline.views.read");
  const value = { title: focusViewTitle, filter: focusFilter };
  let view = views.find((entry) => entry.title === focusViewTitle);
  if (view) await execute("timeline.views.update", { id: view.id, value });
  else view = await execute<{ id: string; title: string }>("timeline.views.create", { value });
  await execute("timeline.views.default", { id: view.id });
  return {
    tickets: tickets.length,
    matching: focusCount,
    viewId: view.id,
    viewTitle: focusViewTitle,
    groupTagId: grouping.id,
  };
}

async function main() {
  const [connectionPath] = process.argv.slice(2);
  if (!connectionPath) throw new Error("Pass the isolated stack's connection.json path.");
  const connection = JSON.parse(readFileSync(connectionPath, "utf8")) as Connection;
  const baseUrl = `http://127.0.0.1:${connection.apiPort}`;
  const headers = { authorization: `Bearer ${connection.apiToken}`, "content-type": "application/json" };
  const projectsReply = await fetch(`${baseUrl}/v1/projects/query`, { headers });
  if (!projectsReply.ok) throw new Error(`Reading isolated projects failed: HTTP ${projectsReply.status}`);
  const projects = (await projectsReply.json()).items as { id: string; name: string }[];
  const project = projects.find((entry) => entry.name === "project");
  if (!project) throw new Error("The isolated demo project is missing.");
  const execute: Execute = async <T>(command: string, params: Record<string, unknown> = {}) => {
    const response = await fetch(
      `${baseUrl}/v1/projects/${project.id}/extensions/commands/pstdio.pstdio-planner.command.${command}/execute`,
      { method: "POST", headers, body: JSON.stringify({ params }) },
    );
    const body = await response.json();
    if (!response.ok || body.outcome?.status !== "success") {
      throw new Error(`${command}: ${body.outcome?.error?.message ?? `HTTP ${response.status}`}`);
    }
    return body.outcome.value as T;
  };
  const start = performance.now();
  const fixture = await seedPlannerStress(execute, (count) =>
    process.stderr.write(`Planner stress tickets: ${count}/${stressTicketCount}\n`),
  );
  // Preserve the same five-lane diagnostic fixture through the ordinary grouping preference.
  const extensionsReply = await fetch(`${baseUrl}/v1/projects/${project.id}/extensions`, { headers });
  if (!extensionsReply.ok) throw new Error(`Reading extensions failed: HTTP ${extensionsReply.status}`);
  const { extensions } = (await extensionsReply.json()) as { extensions: { id: string; extensionId: string }[] };
  const planner = extensions.find(({ extensionId }) => extensionId === "pstdio.planner");
  if (!planner) throw new Error("Planner is missing from the stress project.");
  const preferenceUrl = `${baseUrl}/v1/projects/${project.id}/extensions/${planner.id}/preferences/timelineViewState?scope=project`;
  const preferenceReply = await fetch(preferenceUrl, { headers });
  if (!preferenceReply.ok) throw new Error(`Reading Timeline preferences failed: HTTP ${preferenceReply.status}`);
  const preference = (await preferenceReply.json()) as { value?: Record<string, string> };
  const key = `pstdio.planner.timeline-presentation:${project.id}`;
  const saved = JSON.parse(preference.value?.[key] ?? "{}");
  const selected = await fetch(preferenceUrl, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      value: { ...preference.value, [key]: JSON.stringify({ ...saved, groupTagId: fixture.groupTagId }) },
    }),
  });
  if (!selected.ok) throw new Error(`Selecting Timeline grouping failed: HTTP ${selected.status}`);
  const timelineUrl = `${connection.dashboardUrl.replace(/\/$/, "")}/projects/${project.id}/extensions/pstdio.pstdio-planner/ticket-timeline`;
  process.stdout.write(
    `${JSON.stringify({ ...fixture, projectId: project.id, timelineUrl, seedMs: Math.round(performance.now() - start) })}\n`,
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
