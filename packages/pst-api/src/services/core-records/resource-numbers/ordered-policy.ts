import type { Change, JsonObject, OrderedPolicy, RecordState } from "pstdio-records";
import { applyVisible, valueChange } from "pstdio-records";
import { recordId } from "../../records/identity";
import {
  aliasValue,
  InvalidNumberMetadataError,
  numberId,
  parseNumber,
  parsePrefix,
  prefixId,
  type ResourceNumberValue,
  type ResourcePrefixValue,
  shorthandAddress,
} from "./model";

type Context = Parameters<OrderedPolicy>[0];
interface ProposedRow {
  before: RecordState | undefined;
  value: JsonObject;
  changes: Change[];
  kind: string;
}
interface NumberPlan {
  context: Context;
  rows: Map<string, ProposedRow>;
  floors: Map<string, ResourcePrefixValue>;
  requestedFloors: Map<string, number>;
  duplicates: Set<string>;
  fresh: number;
}
class NumberRefusal extends Error {
  constructor(
    readonly code: string,
    readonly id: string,
  ) {
    super(code);
  }
}
const deny = (code: string, id: string): never => {
  throw new NumberRefusal(code, id);
};
const prefixKey = (prefix: string) => recordId("core", prefixId(prefix));
const isInitial = (changes: Change[]) => changes.some((change) => change.set?.["/operationKey"] !== undefined);
const proposals = (context: Context) => {
  const rows = new Map<string, ProposedRow>();
  for (const change of context.save.changes) {
    if (change.kind !== "core/resource-prefix" && change.kind !== "core/resource-number") continue;
    if (change.del) deny("resource_number_history_required", change.id);
    const previous = rows.get(change.id);
    const before = previous?.before ?? context.get(change.id);
    rows.set(change.id, {
      before,
      kind: change.kind,
      value: applyVisible(previous?.value ?? before?.val ?? {}, change, {}),
      changes: [...(previous?.changes ?? []), change],
    });
  }
  return rows;
};
const prepareFloors = (plan: NumberPlan) => {
  for (const [id, row] of plan.rows) {
    if (row.kind !== "core/resource-prefix") continue;
    const wanted = parsePrefix(row.value);
    if (id !== prefixKey(wanted.prefix)) deny("invalid_resource_prefix", id);
    const before = row.before && parsePrefix(row.before.val);
    if (before && (before.extensionId !== wanted.extensionId || before.resourceKind !== wanted.resourceKind))
      deny("resource_prefix_owned", id);
    plan.floors.set(wanted.prefix, { ...(before ?? wanted), next: before?.next ?? 1 });
    plan.requestedFloors.set(wanted.prefix, wanted.next);
  }
};
const duplicateAllocation = (plan: NumberPlan, row: ProposedRow, wanted: ResourceNumberValue, id: string) => {
  if (!isInitial(row.changes)) return false;
  const before = row.before && parseNumber(row.before.val);
  if (before) {
    if (before.operationKey !== wanted.operationKey || before.requestFingerprint !== wanted.requestFingerprint)
      deny("resource_exists", id);
    plan.duplicates.add(id);
    plan.duplicates.add(recordId(wanted.extensionId, wanted.resourceId));
    return true;
  }
  if (plan.context.get(recordId(wanted.extensionId, wanted.resourceId))) deny("resource_exists", id);
  plan.fresh++;
  return false;
};
export const storedLinks = (value: ResourceNumberValue) => ({
  ...Object.fromEntries(
    Object.entries(value.links).filter(([key]) => !key.startsWith("current:") && !key.startsWith("alias:")),
  ),
  [`current:${recordId("core", shorthandAddress(`${value.prefix}-${value.value}`))}`]: true,
  ...Object.fromEntries(value.aliases.map((alias) => [`alias:${recordId("core", shorthandAddress(alias))}`, true])),
});
const numberValue = (
  wanted: ResourceNumberValue,
  before: ResourceNumberValue | undefined,
  floor: ResourcePrefixValue,
  id: string,
) => {
  const next = structuredClone(wanted);
  if (!before) {
    next.value = Math.max(next.value, floor.next);
    if (next.value !== wanted.value) next.aliases.push(`${wanted.prefix}-${wanted.value}`);
  } else {
    if (before.prefix !== wanted.prefix || before.value !== wanted.value) deny("resource_number_immutable", id);
    next.aliases.push(...before.aliases);
  }
  next.aliases = [...new Set(next.aliases)].filter((alias) => alias !== `${next.prefix}-${next.value}`).sort();
  floor.next = Math.max(floor.next, next.value + 1, ...next.aliases.map((alias) => aliasValue(alias, next.prefix) + 1));
  if (!Number.isSafeInteger(floor.next)) deny("resource_number_exhausted", id);
  next.links = storedLinks(next);
  return next;
};
const applyNumber = (plan: NumberPlan, id: string, row: ProposedRow) => {
  const wanted = parseNumber(row.value);
  if (id !== recordId("core", numberId(wanted.extensionId, wanted.resourceKind, wanted.resourceId)))
    deny("invalid_resource_number", id);
  if (duplicateAllocation(plan, row, wanted, id)) return;
  const floor = plan.floors.get(wanted.prefix) ?? parsePrefix(plan.context.get(prefixKey(wanted.prefix))?.val);
  if (floor.extensionId !== wanted.extensionId || floor.resourceKind !== wanted.resourceKind)
    deny("resource_prefix_owned", id);
  row.value = numberValue(wanted, row.before && parseNumber(row.before.val), floor, id);
  plan.floors.set(wanted.prefix, floor);
};
const derived = (change: Change, before: RecordState | undefined) => ({
  ...change,
  // The engine checks original user conflicts before invoking this canonical rule.
  pbase: Object.fromEntries(
    [...Object.keys(change.set ?? {}), ...(change.unset ?? [])].map((path) => [path, before?.rev ?? 0]),
  ),
});
const derivedChanges = (plan: NumberPlan) => {
  const changes = plan.context.save.changes.filter(
    (change) => !plan.rows.has(change.id) && !plan.duplicates.has(change.id),
  );
  const schema = { "core/resource-number": {}, "core/resource-prefix": {} };
  for (const [id, row] of plan.rows) {
    if (row.kind !== "core/resource-number" || plan.duplicates.has(id)) continue;
    const change = valueChange(id, row.kind, row.value, row.before, schema, () => undefined);
    if (change) changes.push(derived(change, row.before));
  }
  for (const floor of plan.floors.values()) {
    floor.next = Math.max(floor.next, plan.requestedFloors.get(floor.prefix) ?? 1);
    const id = prefixKey(floor.prefix),
      before = plan.context.get(id);
    const change = valueChange(id, "core/resource-prefix", floor, before, schema, () => undefined);
    if (change) changes.push(derived(change, before));
  }
  return changes;
};
const reconcile = (context: Context) => {
  const rows = proposals(context);
  if (!rows.size) return { changes: context.save.changes };
  const plan: NumberPlan = {
    context,
    rows,
    floors: new Map(),
    requestedFloors: new Map(),
    duplicates: new Set(),
    fresh: 0,
  };
  prepareFloors(plan);
  for (const [id, row] of rows) if (row.kind === "core/resource-number") applyNumber(plan, id, row);
  if (plan.duplicates.size && plan.fresh) deny("resource_allocation_incomplete", rows.keys().next().value!);
  return { changes: derivedChanges(plan) };
};

/** Deterministic canonical floors, refs and aliases; caller holds one ordered planning transaction. */
export const resourceNumberPolicy: OrderedPolicy = (context) => {
  try {
    return reconcile(context);
  } catch (error) {
    if (!(error instanceof InvalidNumberMetadataError) && !(error instanceof NumberRefusal)) throw error;
    const id =
      error instanceof NumberRefusal
        ? error.id
        : context.save.changes.find((change) => change.kind.startsWith("core/resource-"))!.id;
    return {
      refused: {
        status: "refused",
        code: error instanceof NumberRefusal ? error.code : "invalid_resource_number",
        conflicts: [{ id, path: "#exists" }],
      },
    };
  }
};

// A plain allocation includes the optimistic counter in the same save as
// the new items. Only the canonical number policy can reassign that counter.
// First claims also repeat the immutable prefix owner, which must still match.
const ownerFields = ["prefix", "extensionId", "resourceKind"] as const;
const prefixFields = new Set(["/next", ...ownerFields.map((key) => `/${key}`)]);
resourceNumberPolicy.canReconcileDerivedRow = ({ row, save }) => {
  if (row.kind !== "core/resource-prefix") return false;
  const floors = save.changes.filter((change) => change.kind === row.kind);
  const floor = floors[0];
  if (floors.length !== 1 || !floor || floor.id !== row.id || floor.del || floor.unset || !floor.set) return false;
  const patch = floor.set;
  if (Object.keys(patch).some((path) => !prefixFields.has(path))) return false;
  if (ownerFields.some((key) => `/${key}` in patch && patch[`/${key}`] !== row.val[key])) return false;
  const next = patch["/next"];
  if (typeof next !== "number" || !Number.isSafeInteger(next)) return false;
  const claims = save.changes.filter((change) => change.kind === "core/resource-number");
  return (
    claims.length > 0 &&
    claims.every(
      ({ set }, index) =>
        set &&
        typeof set["/operationKey"] === "string" &&
        set["/value"] === next - claims.length + index &&
        ownerFields.every((key) => set[`/${key}`] === row.val[key]),
    )
  );
};

// A device can allocate its first number offline while another establishes the
// same prefix. Only the derived counter may differ. The ordered rule above
// assigns the next available value and retains the old shorthand as an alias.
resourceNumberPolicy.canAdoptPendingCreation = ({ row, peer, saves }) => {
  if (row.kind !== "core/resource-prefix" || !saves.length) return false;
  try {
    const local = parsePrefix(row.val);
    const other = parsePrefix(peer.val);
    if (
      row.id !== prefixKey(local.prefix) ||
      local.prefix !== other.prefix ||
      local.extensionId !== other.extensionId ||
      local.resourceKind !== other.resourceKind
    )
      return false;
    return saves.every((save) => {
      const floors = save.changes.filter((change) => change.id === row.id);
      const numbers = save.changes.filter((change) => change.kind === "core/resource-number");
      if (floors.length !== 1 || !numbers.length || save.changes.length !== numbers.length + 1) return false;
      const floor = parsePrefix(applyVisible({}, floors[0]!, {}));
      return (
        floor.prefix === local.prefix &&
        floor.extensionId === local.extensionId &&
        floor.resourceKind === local.resourceKind &&
        numbers.every((change) => {
          const number = parseNumber(applyVisible({}, change, {}));
          return (
            number.prefix === local.prefix &&
            number.extensionId === local.extensionId &&
            number.resourceKind === local.resourceKind &&
            change.id === recordId("core", numberId(number.extensionId, number.resourceKind, number.resourceId))
          );
        })
      );
    });
  } catch (error) {
    if (error instanceof InvalidNumberMetadataError) return false;
    throw error;
  }
};
