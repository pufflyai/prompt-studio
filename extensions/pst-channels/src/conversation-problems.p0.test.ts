import { expect, test } from "bun:test";
import french from "../l10n/fr.json" with { type: "json" };
import { conversationProblem } from "./conversation-problems";
import { issueGrantParams } from "./grant-commands";

test.each([
  ["request_failed", /check the session/i, /vérifiez la session/i],
  ["execution_device_unavailable", /assigned device/i, /appareil attribué/i],
  ["delivery_uncertain", /check the slack thread before/i, /vérifiez le fil slack avant/i],
  ["delivery_failed", /check.*slack/i, /vérifiez.*slack/i],
  ["binding_changed", /binding changed/i, /liaison.*a changé/i],
  ["access_denied", /no longer authorized/i, /plus autorisé/i],
  ["platform_rejected", /slack rejected/i, /slack a refusé/i],
  ["rate_limited", /slack limited/i, /slack a limité/i],
  ["retry_window_expired", /expired/i, /expiré/i],
] as const)("shows safe English and French explanations for %s", (code, english, frenchText) => {
  expect(conversationProblem(code, "en")).toMatch(english);
  expect(conversationProblem(code, "fr-CA")).toMatch(frenchText);
});

test("keeps unknown diagnostic text out of the conversation", () => {
  expect(conversationProblem("unexpected transport detail", "fr")).toBeNull();
});

test("keeps stable authorization choices and gives each a French label", () => {
  const translations: Readonly<Record<string, string>> = french;
  expect(
    issueGrantParams.kind.options.map(({ value, localizedLabel }) => [
      value,
      typeof localizedLabel === "object" ? translations[localizedLabel.$l10n] : undefined,
    ]),
  ).toEqual([
    ["human", "Mes actions dans le tableau de bord"],
    ["session-request", "Demande de session précise"],
    ["automation", "Exécution d’automatisation précise"],
  ]);
});
