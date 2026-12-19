import { expect, test } from "bun:test";
import type { AgentInfo } from "pstdio-api-contracts";
import { settleAgentAvailability, UNCONFIRMED_AVAILABILITY_GRACE_MS } from "./use-agents";

const agent = (availability: AgentInfo["availability"]): AgentInfo => ({
  id: "claude",
  name: "Claude",
  availability,
  capabilities: [],
  supportsModels: true,
});
const installed = agent({ type: "INSTALLED" });
const unanswered = agent({ type: "NOT_FOUND", reason: "The check took too long.", inconclusive: true });

test("an unanswered probe keeps the last confirmed availability", () => {
  const [settled] = settleAgentAvailability([installed], [unanswered], 1_000);
  expect(settled.availability).toEqual({ type: "INSTALLED" });
  expect(settled.unconfirmedSince).toBe(1_000);
});

test("a probe that stays unanswered past the grace period is shown as unavailable", () => {
  const [first] = settleAgentAvailability([installed], [unanswered], 1_000);
  const [held] = settleAgentAvailability([first], [unanswered], 1_000 + UNCONFIRMED_AVAILABILITY_GRACE_MS - 1);
  expect(held.availability.type).toBe("INSTALLED");
  const [expired] = settleAgentAvailability([held], [unanswered], 1_000 + UNCONFIRMED_AVAILABILITY_GRACE_MS);
  expect(expired.availability).toEqual({ type: "NOT_FOUND", reason: "The check took too long.", inconclusive: false });
});

test("an answered probe clears the grace period", () => {
  const [first] = settleAgentAvailability([installed], [unanswered], 1_000);
  const [answered] = settleAgentAvailability([first], [installed], 2_000);
  expect(answered).toEqual(installed);
  const [again] = settleAgentAvailability([answered], [unanswered], 90_000);
  expect(again.availability.type).toBe("INSTALLED");
  expect(again.unconfirmedSince).toBe(90_000);
});

test("a first unanswered probe stays unconfirmed", () => {
  const [settled] = settleAgentAvailability(undefined, [unanswered], 1_000);
  expect(settled.availability.inconclusive).toBe(true);
});
