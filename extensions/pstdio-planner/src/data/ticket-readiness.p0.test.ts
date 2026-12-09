import { expect, test } from "bun:test";
import { fixture } from "../commands/project.fixture";
import { ticketsCollection } from "./ticket-context.fixture";
import { readReadinessWarnings } from "./ticket-readiness";

test("reports every missing and cyclic prerequisite in the dependency closure", async () => {
  const { ctx, ticket, storage } = await fixture();
  const first = await ticket("First");
  const second = await ticket("Second", [first.id]);
  const target = await ticket("Target");
  const tickets = ticketsCollection(storage);
  await tickets.put(first.id, { ...first, dependsOn: [second.id, "T-404"] });
  await tickets.put(target.id, { ...target, dependsOn: ["T-400", second.id, "T-401"] });

  const { warnings } = await readReadinessWarnings(ctx, target.id);

  expect(warnings.filter(({ reason }) => reason !== "not-completed")).toEqual([
    expect.objectContaining({ ticket: "T-400", reason: "dependency-missing" }),
    expect.objectContaining({ ticket: second.shorthand, reason: "dependency-cycle" }),
    expect.objectContaining({ ticket: "T-404", reason: "dependency-missing" }),
    expect.objectContaining({ ticket: "T-401", reason: "dependency-missing" }),
  ]);
});

test("finds a prerequisite named by a lowercase shorthand", async () => {
  const { ctx, ticket, storage } = await fixture();
  const prerequisite = await ticket("Prerequisite");
  const target = await ticket("Target");
  await ticketsCollection(storage).put(target.id, { ...target, dependsOn: [prerequisite.shorthand.toLowerCase()] });

  const { warnings } = await readReadinessWarnings(ctx, target.id);

  expect(warnings).toEqual([expect.objectContaining({ ticket: prerequisite.shorthand, reason: "not-completed" })]);
});
