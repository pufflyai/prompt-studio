import { z } from "zod";
import { contentJson } from "./content";

export const BOOK_PATH = "docs/decision-book/book.json";
export const bookGroupSchema = z.enum(["Core", "Extensions", "Workbench"]);
export const chapterSchema = z
  .object({ id: z.number().int().positive(), title: z.string().trim().min(1), group: bookGroupSchema })
  .strict();
const reference = z
  .string()
  .regex(/^D-(?!000$)(?:\d{3}|[1-9]\d{3,})$/)
  .refine((id) => Number.isSafeInteger(Number(id.slice(2))));
export const ruleSchema = z
  .object({
    ref: reference,
    chapter: z.number().int().positive(),
    title: z.string().trim().min(1),
    level: z.number().int().min(0).max(3),
    statement: z.string().trim().min(1),
    rationale: z.string().default(""),
    alternative: z.string().optional(),
    status: z.enum(["accepted", "proposed"]),
    proposedAt: z.iso.datetime().optional(),
    acceptedAt: z.iso.datetime().optional(),
    section: z.string().default("Behavior"),
    acceptance: z.array(z.object({ statement: z.string().trim().min(1), tests: z.array(z.string()) })),
    related: z.array(reference),
    governing: z.array(reference).default([]),
  })
  .strict();
export const bookSchema = z
  .object({
    version: z.literal(1),
    chapters: z.array(chapterSchema),
    rules: z.array(ruleSchema),
    retired: z.array(reference),
  })
  .strict();
export type Rule = z.infer<typeof ruleSchema>;
export type Book = z.infer<typeof bookSchema>;
export type Chapter = z.infer<typeof chapterSchema>;
export const stableRef = (ref: string) => ref.replace(/^IDEA-(\d+)$/, "D-$1");
export const ideaRef = (ref: string) => ref.replace(/^D-/, "IDEA-");
export const ruleLabel = (rule: Rule) => rule.status === "proposed" ? ideaRef(rule.ref) : rule.ref;
export const operationSchema = z
  .object({
    type: z.enum(["ADD", "AMEND", "REMOVE", "MOVE"]),
    before: ruleSchema.nullable(),
    after: ruleSchema.nullable(),
  })
  .strict();
export type Operation = z.infer<typeof operationSchema>;
export const findRule = (rules: Rule[], ref: string) => rules.find((rule) => rule.ref === ref);
export const resolveRule = (rules: Rule[], ref: string) =>
  findRule(rules, stableRef(ref));
export function referenceLabel(rules: Rule[], ref: string) {
  const rule = resolveRule(rules, ref);
  return rule ? ruleLabel(rule) : ref;
}
export const sameRule = (left: Rule | undefined | null, right: Rule | undefined | null) =>
  contentJson(left) === contentJson(right);
export const emptyBook = () => ({
  version: 1 as const,
  chapters: [] as Chapter[],
  rules: [] as Rule[],
  retired: [] as string[],
});

export const bookIssues = (book: Book) => {
  const issues: string[] = [];
  const refs = new Set<string>();
  const chapters = new Set(book.chapters.map((x) => x.id));
  if (chapters.size !== book.chapters.length) issues.push("Duplicate chapter identities.");
  for (const rule of book.rules) {
    if (refs.has(rule.ref) || book.retired.includes(rule.ref))
      issues.push(`${rule.ref}: duplicate or retired identity.`);
    refs.add(rule.ref);
    if (!chapters.has(rule.chapter)) {
      issues.push(`${rule.ref}: unknown chapter.`);
    }
    for (const ref of [...rule.related, ...rule.governing])
      if (ref === rule.ref || !findRule(book.rules, ref)) issues.push(`${rule.ref}: unresolved reference ${ref}.`);
  }
  return issues;
};
// The extension dates rules when it writes them, so an amendment or import never has to.
export function dateRules(previous: Book | null, next: Book, now = new Date().toISOString()): Book {
  const rules = next.rules.map(({ proposedAt, acceptedAt, ...rule }) => {
    const before = findRule(previous?.rules ?? [], rule.ref);
    // A rule that was written or accepted before dates existed keeps an unknown date. A rule that is accepted again
    // gets a new date, also when the change still names the old one.
    const proposed = proposedAt ?? (before ? before.proposedAt : now);
    const known = acceptedAt ?? (before ? before.acceptedAt : now);
    const accepted = before?.status === "proposed" ? now : known;
    return {
      ...rule,
      ...(proposed && { proposedAt: proposed }),
      ...(rule.status === "accepted" && accepted && { acceptedAt: accepted }),
    };
  });
  // Parsing puts the fields in the order of the schema, so a change to one rule leaves the others alone in the file.
  return bookSchema.parse({ ...next, rules });
}
const applyUnchecked = (book: Book, operations: Operation[]) => {
  let rules = book.rules;
  const retired = [...book.retired];
  for (const operation of operations) {
    if (operation.type === "REMOVE") {
      rules = rules.filter((rule) => rule.ref !== operation.before?.ref);
      if (operation.before) retired.push(operation.before.ref);
    } else if (operation.after) {
      const after = operation.after;
      rules = findRule(rules, after.ref)
        ? rules.map((rule) => (rule.ref === after.ref ? after : rule))
        : [...rules, after];
    }
  }
  return { ...book, rules, retired: [...new Set(retired)] };
};
const targetIssues = (book: Book, operation: Operation) => {
  const ref = operation.after?.ref ?? operation.before?.ref ?? "";
  if (operation.type === "ADD") {
    if (operation.before || !operation.after) return [`${ref}: invalid ADD.`];
    if (book.retired.includes(ref)) return [`${ref}: identity is retired.`];
    if (findRule(book.rules, ref)) return [`${ref}: identity already exists.`];
    return [];
  }
  if (!operation.before) return [`${ref}: prior content is required.`];
  if (!sameRule(findRule(book.rules, operation.before.ref), operation.before))
    return [`${ref}: target changed. Reconcile against its current content.`];
  if (operation.type === "REMOVE") return operation.after ? [`${ref}: REMOVE has no after content.`] : [];
  if (operation.after?.ref !== operation.before.ref) {
    return [`${ref}: preserve identity.`];
  }
  if (
    operation.type === "MOVE" &&
    !sameRule(operation.before, { ...operation.after, chapter: operation.before.chapter })
  )
    return [`${ref}: MOVE preserves all content except placement.`];
  return [];
};
export const operationIssues = (book: Book, operations: Operation[]) => {
  const parsed = z.array(operationSchema).safeParse(operations);
  if (!parsed.success) return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  const refs = operations.map((op) => op.after?.ref ?? op.before?.ref);
  const duplicates = refs
    .filter((ref, index) => refs.indexOf(ref) !== index)
    .map((ref) => `${ref}: overlapping operations.`);
  return [
    ...new Set([
      ...duplicates,
      ...operations.flatMap((op) => targetIssues(book, op)),
      ...bookIssues(applyUnchecked(book, operations)),
    ]),
  ];
};
export const applyOperations = (book: Book, operations: Operation[]) => {
  const issues = operationIssues(book, operations);
  if (issues.length) throw new Error(issues.join("\n"));
  return bookSchema.parse(applyUnchecked(book, operations));
};
export const reconcileOperations = (book: Book, operations: Operation[]) =>
  operations.map((operation) => {
    if (operation.type === "ADD") return operation;
    const before = findRule(book.rules, operation.before!.ref);
    if (!before) throw new Error("The target was removed. Prepare a new change.");
    const after = operation.type === "MOVE" ? { ...before, chapter: operation.after!.chapter } : operation.after;
    return { ...operation, before, after };
  });
export const removalOperations = (book: Book, target: Rule) => [
  { type: "REMOVE" as const, before: target, after: null },
  ...book.rules
    .filter((rule) => rule.related.includes(target.ref) || rule.governing.includes(target.ref))
    .map((before) => ({
      type: "AMEND" as const,
      before,
      after: {
        ...before,
        related: before.related.filter((ref) => ref !== target.ref),
        governing: before.governing.filter((ref) => ref !== target.ref),
      },
    })),
];
export const serializeBook = (book: Book) => `${JSON.stringify(book, null, 2)}\n`;
export const parseBook = (content: string) => {
  const book = bookSchema.parse(JSON.parse(content));
  const issues = bookIssues(book);
  if (issues.length) throw new Error(issues.join("\n"));
  return book;
};
