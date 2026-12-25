import type {
  JsonObject,
  RecordModelBinding,
  RecordModelCursor,
  RecordModelReadAt,
  RecordModelWindow,
} from "@pstdio/sdk/extensions";
import type { TicketContext } from "./ticket-identity";
import { navigationModel } from "./ticket-order-model";
import { ticketLineage } from "./ticket-resource-hierarchy";

type Label = { id: string; parentId?: string; shorthand: string };
type Group = { rules: JsonObject[] };
type Input = Pick<TicketContext, "resources" | "storage">;
type Page = RecordModelWindow["rows"];
type Snapshot = { binding: RecordModelBinding; at: RecordModelReadAt };

const labelsFor = async (ctx: Input, rows: Page) => {
  const labels = new Map<string, Label>();
  const parents = new Map<string, string | undefined>();
  for (const { fields } of rows) {
    const id = String(fields.logical);
    if (!parents.has(id) || fields.importedId)
      parents.set(id, typeof fields.parentId === "string" ? fields.parentId : undefined);
  }
  const keys = [...parents.keys()];
  for (let offset = 0; offset < keys.length; offset += 100) {
    const ids = keys.slice(offset, offset + 100);
    const identities = await ctx.resources.identityMany({ kind: "ticket", ids });
    for (const identity of identities)
      if (identity)
        labels.set(identity.id, { id: identity.id, shorthand: identity.shorthand, parentId: parents.get(identity.id) });
  }
  return labels;
};

// Resolve only the ancestors needed by this page. A missing parent ends that branch.
// Use the same selection revision for every lookup, including after a cursor boundary.
const ancestors = async (ctx: Input, snapshot: Snapshot, tickets: Map<string, Label>, breadcrumb: boolean) => {
  const models = ctx.storage.records.readModels;
  const labels = new Map(tickets);
  const seen = new Set(tickets.keys());
  let pending = [...tickets.values()];
  while (pending.length) {
    const keys = [...new Set(pending.flatMap(({ parentId }) => (parentId && !seen.has(parentId) ? [parentId] : [])))];
    pending = [];
    for (let offset = 0; offset < keys.length; offset += 100) {
      const ids = keys.slice(offset, offset + 100);
      for (const id of ids) seen.add(id);
      const { selection } = await models.select({ ...snapshot, plan: "numberParents", args: { ids } });
      const page = await models.project({ selection, limit: 500 });
      const found = await labelsFor(ctx, page.rows);
      for (const label of found.values()) {
        labels.set(label.id, label);
        if (breadcrumb) pending.push(label);
      }
    }
  }
  return labels;
};

const matches = (rule: JsonObject, label: string) => {
  if (rule.op === "empty") return !label;
  const value = String(rule.value).toLowerCase();
  return rule.op === "is" ? label.toLowerCase() === value.trim() : label.toLowerCase().includes(value);
};

const collectMatches = (
  tickets: Map<string, Label>,
  labels: Map<string, Label>,
  breadcrumb: boolean,
  rules: JsonObject[],
  results: Set<string>[],
) => {
  for (const ticket of tickets.values()) {
    const lineage = ticketLineage(ticket, labels);
    const id = breadcrumb ? lineage.map((row) => row.shorthand).join(" / ") : "";
    const parent = lineage.at(-2)?.shorthand ?? "";
    for (const [index, rule] of rules.entries())
      if (matches(rule, rule.field === "id" ? id : parent)) results[index]!.add(ticket.id);
  }
};

const compareNumbers = async (ctx: Input, rules: JsonObject[]) => {
  const models = ctx.storage.records.readModels;
  const prepared = await models.prepare({ bundle: navigationModel.id });
  const results = rules.map(() => new Set<string>());
  const breadcrumb = rules.some((rule) => rule.field === "id");
  try {
    const { binding } = prepared;
    const { selection, at } = await models.select({ binding, plan: "numbers" });
    let after: RecordModelCursor | undefined;
    do {
      const page = await models.project({ selection, limit: 500, after });
      const tickets = await labelsFor(ctx, page.rows);
      const labels = await ancestors(ctx, { binding, at }, tickets, breadcrumb);
      collectMatches(tickets, labels, breadcrumb, rules, results);
      after = page.after;
    } while (after);
    await models.validate({ at });
  } finally {
    await prepared.close();
  }
  for (const [index, rule] of rules.entries()) {
    const value = Object.fromEntries(Array.from(results[index]!, (id) => [id, true]));
    Object.assign(rule, { op: "number", field: "logical", value });
  }
};

export const resolveBoardNumbers = async (ctx: Input, groups: Group[]) => {
  // The parent lane supplies a raw parentId. Only the visible parent uses a ticket number.
  const rules = groups.flatMap((group) => group.rules).filter((rule) => rule.field === "id" || rule.field === "parent");
  if (!rules.length) return;
  if (rules.some((rule) => rule.field !== "parent" || rule.op !== "is")) {
    await compareNumbers(ctx, rules);
    return;
  }
  const numbers = new Map<string, JsonObject>();
  for (const rule of rules) {
    const shorthand = String(rule.value).trim().toUpperCase();
    let value = numbers.get(shorthand);
    if (!value) {
      const matches = await ctx.resources.findByShorthand({ kind: "ticket", shorthand });
      value = Object.fromEntries(
        matches.filter((identity) => identity.shorthand === shorthand).map((identity) => [identity.id, true]),
      );
      numbers.set(shorthand, value);
    }
    Object.assign(rule, { op: "parent", field: "parentId", value });
  }
};
