import { type PageQuery, pageLimit, type Skill } from "pst-api-contracts";
import type { SkillReadService } from "../skill-read-service";
import { readSkillCursor, skillCursor } from "./cursor";
import { createSkillLifecycle } from "./lifecycle";
import { writeSkillPreference } from "./preferences";
import type { RecordsSkillsInput, SkillContext } from "./types";
import { readSkillUnit } from "./unit";

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : Number(a.id > b.id));
const find = async (
  input: RecordsSkillsInput,
  context: SkillContext,
  signal: AbortSignal,
  name: string,
  includeDisabled = false,
) => {
  // Legacy resolution is declaration order, independent of immutable-ID query order.
  for (const unit of context.units) {
    const page = await readSkillUnit(input, context, unit, signal, { limit: 2, name, includeDisabled });
    if (page.items.length) return page.items[0]!;
  }
  return null;
};

const querySkills = async (input: RecordsSkillsInput, context: SkillContext, signal: AbortSignal, query: PageQuery) => {
  const units = [...context.units].sort(byId);
  const cursor = readSkillCursor(context, query.cursor);
  const unit = units[cursor.unit];
  if (!unit) return { items: [], nextCursor: null };
  const limit = pageLimit(query);
  if (unit.type === "static") {
    // A package declares one unit per skill. Bound the number inspected,
    // including unavailable or disabled entries, and stay within this installation.
    const items: Skill[] = [];
    let next = cursor.unit;
    while (next - cursor.unit < limit) {
      const candidate = units[next];
      if (candidate?.type !== "static" || candidate.source.extensionInstanceId !== unit.source.extensionInstanceId)
        break;
      const page = await readSkillUnit(input, context, candidate, signal, { limit: 1 });
      items.push(...page.items);
      next++;
    }
    return { items, nextCursor: next < units.length ? skillCursor(context, next) : null };
  }
  const page = await readSkillUnit(input, context, unit, signal, {
    limit,
    after: cursor.after,
  });
  let nextCursor: string | null = null;
  if (page.nextCursor) nextCursor = skillCursor(context, cursor.unit, page.nextCursor);
  else if (cursor.unit + 1 < units.length) nextCursor = skillCursor(context, cursor.unit + 1);
  return { items: page.items, nextCursor };
};

export const createRecordsSkillService = (input: RecordsSkillsInput) => {
  const lifecycle = createSkillLifecycle(input);
  const service = {
    storage: "records" as const,
    list: (projectId: string) =>
      lifecycle.list(projectId, async (context, signal) => {
        const items: Skill[] = [];
        // Explicit full-list consumers traverse bounded windows; query never performs this traversal.
        for (const unit of context.units) {
          let after: string | undefined;
          do {
            const page = await readSkillUnit(input, context, unit, signal, { limit: 200, after });
            items.push(...page.items);
            if (page.nextCursor && page.nextCursor === after) throw new Error("Skill page did not advance");
            after = page.nextCursor ?? undefined;
          } while (after);
        }
        return items.sort((a, b) => a.name.localeCompare(b.name));
      }),
    query: (projectId: string, query: PageQuery = {}) =>
      lifecycle.run(projectId, (context, signal) => querySkills(input, context, signal, query)),
    getByName: (projectId: string, name: string) =>
      lifecycle.run(projectId, (context, signal) => find(input, context, signal, name)),
    setPreference: (
      projectId: string,
      name: string,
      patch: { enabled?: boolean; title?: string; description?: string },
    ) =>
      lifecycle.run(projectId, async (context, signal) => {
        const skill = await find(input, context, signal, name, true);
        if (!skill) return null;
        await writeSkillPreference(input, skill, patch);
        signal.throwIfAborted();
        const refreshed = await find(input, context, signal, name, true);
        if (refreshed) input.eventBus?.emit("skills", "set", refreshed);
        return refreshed;
      }),
    close: lifecycle.close,
  } satisfies SkillReadService;
  return { ...service, watch: lifecycle.watch };
};
