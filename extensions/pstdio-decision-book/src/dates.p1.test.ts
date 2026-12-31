import { expect, test } from "bun:test";
import { bookGroups, canonicalDecisions, lastActivity } from "./decision-list";
import { ruleHistory } from "./history";
import { dateRules, parseBook, serializeBook } from "./model";
import { bookFixture } from "./model.fixture";

const proposedAt = "2026-12-14T09:00:00.000Z";
const acceptedAt = "2026-12-15T10:00:00.000Z";

test("the book stores when a rule was proposed and accepted, and refuses unreadable dates", () => {
  const book = bookFixture();
  Object.assign(book.rules[0], { proposedAt, acceptedAt });
  expect(parseBook(serializeBook(book)).rules[0]).toMatchObject({ proposedAt, acceptedAt });
  Object.assign(book.rules[0], { proposedAt: "last week" });
  expect(() => parseBook(serializeBook(book))).toThrow();
});

test("new and newly accepted rules are dated when they are written, and earlier dates survive", () => {
  const { rules, ...rest } = bookFixture();
  const [rule] = rules;
  const now = "2026-12-20T08:00:00.000Z";
  const write = (before: object | null, after: object) => {
    const previous = before && parseBook(serializeBook({ ...rest, rules: [{ ...rule, ...before }] }));
    const next = parseBook(serializeBook({ ...rest, rules: [{ ...rule, ...after }] }));
    const { proposedAt, acceptedAt } = dateRules(previous, next, now).rules[0];
    return [proposedAt, acceptedAt];
  };
  const proposed = { status: "proposed" };
  expect(write(null, proposed)).toEqual([now, undefined]);
  expect(write(null, {})).toEqual([now, now]);
  // Importing a dated book into an empty project keeps its dates.
  expect(write(null, { proposedAt, acceptedAt })).toEqual([proposedAt, acceptedAt]);
  expect(write({ ...proposed, proposedAt }, {})).toEqual([proposedAt, now]);
  // An amendment that was written without dates must not remove them.
  expect(write({ proposedAt, acceptedAt }, { title: "Clearer" })).toEqual([proposedAt, acceptedAt]);
  expect(write({ proposedAt, acceptedAt }, proposed)).toEqual([proposedAt, undefined]);
  expect(write({}, { title: "Clearer" })).toEqual([undefined, undefined]);
  // Accepting again gives a new date, also when the change was written before the rule was reopened.
  expect(write({ ...proposed, proposedAt }, { proposedAt, acceptedAt })).toEqual([proposedAt, now]);
});

test("dating a book leaves the layout of the file alone", () => {
  const book = bookFixture();
  Object.assign(book.rules[0], { proposedAt, acceptedAt });
  const text = serializeBook(parseBook(serializeBook(book)));
  const current = parseBook(text);
  expect(serializeBook(dateRules(current, current))).toBe(text);
});

test("versioned rules are dated by acceptance, then by proposal, and undated rules stay undated", () => {
  const { chapters, rules } = bookFixture();
  const items = canonicalDecisions("w", chapters, [
    { ...rules[0], status: "proposed", proposedAt },
    { ...rules[1], proposedAt, acceptedAt },
    rules[2],
  ]);
  expect(items.map(lastActivity)).toEqual([proposedAt, acceptedAt, ""]);
  const groups = bookGroups(items, "Date", new Date(acceptedAt));
  expect(groups.map(({ label }) => label)).toEqual(["Today", "Yesterday", "Earlier"]);
});

test("rule history runs from newest to oldest and shows one entry for an acceptance", () => {
  const { chapters, rules } = bookFixture();
  const rule = { ...rules[0], proposedAt, acceptedAt };
  const [item] = canonicalDecisions("w", chapters, [rule]);
  const amendment = {
    id: "a",
    title: "Clarify the title",
    reason: "Easier to read",
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T11:00:00.000Z",
    appliedRevision: "r",
    operations: [{ type: "AMEND" as const, before: rule, after: { ...rule, title: "Clear" } }],
  };
  const acceptance = {
    ...amendment,
    id: "b",
    title: "Accept",
    updatedAt: "2026-12-15T10:00:00.004Z",
    operations: [{ type: "AMEND" as const, before: { ...rule, status: "proposed" as const }, after: rule }],
  };
  const elsewhere = { ...amendment, id: "c", operations: [{ type: "REMOVE" as const, before: rules[1], after: null }] };
  expect(ruleHistory(item, [amendment, acceptance, elsewhere]).map(({ text, at }) => [text, at])).toEqual([
    ["Applied · Clarify the title", amendment.updatedAt],
    ["Proposed · Clarify the title", amendment.createdAt],
    ["Accepted in Core · D-011", acceptedAt],
    ["Proposed in Core · IDEA-011", proposedAt],
  ]);
  // An acceptance that was withdrawn, or replaced by a later one, stays visible.
  const [reopened] = canonicalDecisions("w", chapters, [{ ...rule, status: "proposed", acceptedAt: undefined }]);
  expect(ruleHistory(reopened, [acceptance]).map(({ text }) => text)).toContain("Applied · Accept");
  const later = { ...rule, acceptedAt: "2026-12-18T10:00:00.000Z" };
  const [again] = canonicalDecisions("w", chapters, [later]);
  expect(ruleHistory(again, [acceptance]).map(({ text }) => text)).toContain("Applied · Accept");
  const [undated] = canonicalDecisions("w", chapters, [rules[0]]);
  expect(ruleHistory(undated, [])).toEqual([{ key: "accepted", text: "Accepted in Core · D-011" }]);
  const asked = { id: "r", workspaceId: "w", decision: undated.id, context: "Why", at: proposedAt };
  expect(ruleHistory(undated, [], [asked]).map(({ key }) => key)).toEqual(["accepted", "r:review"]);
});
