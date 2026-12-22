import {
  normalizeBooleanViewRule,
  type ViewFilterGroup,
  type ViewFilterRule,
} from "pst-api-contracts/extension-kernel";
import { type CollectionQueryField, supportedCondition } from "./collection-view-filter";

type Read = (key: string) => unknown;
type RowTest = (read: Read) => boolean;
type Fields = Record<string, CollectionQueryField>;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date-only value names a day on the viewer's calendar, not midnight in UTC. */
export const parseViewDate = (value: unknown) => {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const day = typeof value === "string" ? DATE_ONLY.exec(value) : null;
  const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const getAttributeValue = (read: Read, descriptor: CollectionQueryField) => {
  const raw = read(descriptor.field);
  if (descriptor.kind === "enum-multi")
    return Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : [];
  return raw;
};
const getAttributeStringValues = (row: Read, descriptor: CollectionQueryField): string[] => {
  const value = getAttributeValue(row, descriptor);
  if (descriptor.kind === "boolean") return typeof value === "boolean" ? [String(value)] : [];
  if (descriptor.kind === "enum-multi") return value as string[];
  if (value === null || value === undefined) return [];
  if (typeof value === "string") return value === "" ? [] : [value];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  return [];
};

const RELATIVE_DAY = /^today([+-]\d+)?$/;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const dayKey = (date: Date) => date.getFullYear() * 10_000 + (date.getMonth() + 1) * 100 + date.getDate();

/** Relative days resolve against the viewer's local date each time the view renders. */
export const resolveViewDay = (value: string, today: Date) => {
  const relative = RELATIVE_DAY.exec(value);
  if (relative) {
    const offset = Number(relative[1] ?? 0);
    return dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  }
  const iso = ISO_DAY.exec(value);
  if (!iso) return undefined;
  return Number(iso[1]) * 10_000 + Number(iso[2]) * 100 + Number(iso[3]);
};

const rowDay = (value: unknown) => {
  const date = parseViewDate(value);
  return date && dayKey(date);
};

const rowNumber = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
};

const rowText = (row: Read, field: CollectionQueryField) =>
  getAttributeStringValues(row, field).join(" ").toLowerCase();

const compareTests: Record<string, (left: number, right: number) => boolean> = {
  is: (left, right) => left === right,
  gt: (left, right) => left > right,
  gte: (left, right) => left >= right,
  lt: (left, right) => left < right,
  lte: (left, right) => left <= right,
  "is-before": (left, right) => left < right,
  "is-after": (left, right) => left > right,
  "is-on-or-before": (left, right) => left <= right,
  "is-on-or-after": (left, right) => left >= right,
};

const ordered = (read: (value: unknown) => number | undefined, condition: string, target: number) => {
  if (condition === "is-not") return (value: unknown) => read(value) !== target;
  const test = compareTests[condition]!;
  return (value: unknown) => {
    const left = read(value);
    return left !== undefined && test(left, target);
  };
};

const compileListRule = (field: CollectionQueryField, condition: string, value: string[]): RowTest | undefined => {
  if (value.length === 0) return undefined;
  const matched = (row: Read) => getAttributeStringValues(row, field).filter((entry) => value.includes(entry));
  if (condition === "is-any-of" || condition === "has-any-of") return (row) => matched(row).length > 0;
  if (condition === "is-none-of" || condition === "has-none-of") return (row) => matched(row).length === 0;
  if (condition === "has-all-of") return (row) => new Set(matched(row)).size === new Set(value).size;
  return undefined;
};

const compileTextRule = (field: CollectionQueryField, condition: string, value: string): RowTest | undefined => {
  if (value === "") return undefined;
  const needle = value.toLowerCase();
  if (condition === "contains") return (row) => rowText(row, field).includes(needle);
  if (condition === "does-not-contain") return (row) => !rowText(row, field).includes(needle);
  if (condition === "is") return (row) => rowText(row, field) === needle;
  if (condition === "is-not") return (row) => rowText(row, field) !== needle;
  return undefined;
};

const compileValueRule = (
  field: CollectionQueryField,
  condition: string,
  value: ViewFilterRule["value"],
  today: Date,
): RowTest | undefined => {
  const kind = field.kind;
  if (Array.isArray(value)) return compileListRule(field, condition, value);
  if (kind === "boolean" && typeof value === "boolean") {
    return (row) => {
      const actual = getAttributeValue(row, field);
      if (condition === "is-not" && (actual === undefined || actual === null)) return true;
      return typeof actual === "boolean" && (condition === "is" ? actual === value : actual !== value);
    };
  }
  if (kind === "number" && typeof value === "number") {
    const test = ordered(rowNumber, condition, value);
    return (row: Read) => test(getAttributeValue(row, field));
  }
  if (kind === "date" && typeof value === "string") {
    const target = resolveViewDay(value, today);
    if (target === undefined) return undefined;
    const test = ordered(rowDay, condition, target);
    return (row: Read) => test(getAttributeValue(row, field));
  }
  if (kind === "string" && typeof value === "string") return compileTextRule(field, condition, value);
  return undefined;
};

/** Returns undefined for a rule that is still being built or no longer fits its field. */
const compileRule = (rule: ViewFilterRule, fields: Fields, today: Date): RowTest | undefined => {
  const field = Object.hasOwn(fields, rule.attributeId) ? fields[rule.attributeId] : undefined;
  if (!field || field.filterable === false) return undefined;
  rule = normalizeBooleanViewRule(rule, field);
  const condition = supportedCondition(field.kind, rule);
  if (!condition) return undefined;
  if (condition === "is-empty") return (row) => getAttributeStringValues(row, field).length === 0;
  if (condition === "is-not-empty") return (row) => getAttributeStringValues(row, field).length > 0;
  return compileValueRule(field, condition, rule.value, today);
};

const compileGroup = (group: ViewFilterGroup, fields: Fields, today: Date): RowTest | undefined => {
  const tests = group.rules.flatMap((rule) => {
    const test = compileRule(rule, fields, today);
    return test ? [test] : [];
  });
  for (const child of group.groups ?? []) {
    const test = compileGroup(child, fields, today);
    if (test) tests.push(test);
  }
  if (tests.length === 0) return undefined;
  if (group.conjunction === "or") return (row) => tests.some((test) => test(row));
  return (row) => tests.every((test) => test(row));
};

/** Evaluate a saved filter on an in-memory projection. Incomplete or unavailable conditions are ignored. */
export const filterCollectionRows = <Row>(
  rows: Row[],
  filter: ViewFilterGroup,
  fields: Fields,
  read: (row: Row, key: string) => unknown,
  today = new Date(),
) => {
  const test = compileGroup(filter, fields, today);
  return test ? rows.filter((row) => test((key) => read(row, key))) : rows;
};
