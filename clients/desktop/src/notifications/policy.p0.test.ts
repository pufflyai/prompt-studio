import { expect, test } from "bun:test";
import { initialNotificationSettings } from "pstdio-api-contracts";
import { createNotificationPolicy, mergeNotificationSettings } from "./policy";

const event = { id: "one", projectId: "project", sessionId: "s", kind: "success" as const };
const settings = initialNotificationSettings();
test("concurrent saves in another window cannot undo revocations", () => {
  const snapshot = { ...settings, extensions: ["revoked"] };
  const current = { ...settings, failure: false, extensions: ["granted"] };
  const next = { ...snapshot, sound: true, extensions: ["revoked", "extra"] };
  expect(mergeNotificationSettings(current, snapshot, next)).toEqual({
    ...current,
    sound: true,
    extensions: ["granted", "extra"],
  });
});

const away = { focused: true, visible: false };
test("notifications require opt-in and respect preferences, focus and repeated delivery", () => {
  const allow = createNotificationPolicy();
  expect(allow(event, null, away)).toBe(false);
  expect(allow({ ...event, id: "2" }, settings, { focused: true, visible: true })).toBe(false);
  expect(allow({ ...event, id: "2" }, settings, away)).toBe(false);
  expect(allow({ ...event, id: "3" }, settings, away)).toBe(true);
  expect(allow({ ...event, id: "3", kind: "failure" }, settings, away)).toBe(false);
  expect(allow({ ...event, id: "3" }, settings, away)).toBe(false);
  expect(allow({ ...event, id: "4" }, { ...settings, mode: "background" }, away)).toBe(false);
  expect(allow({ ...event, id: "5" }, { ...settings, mode: "always" }, { focused: true, visible: true })).toBe(true);
  expect(allow({ ...event, id: "6" }, { ...settings, success: false }, away)).toBe(false);
  expect(allow({ ...event, id: "7" }, { ...settings, mode: "never" }, away)).toBe(false);
});
test("only deliver an input after a live start and a still eligible confirmation", () => {
  const allow = createNotificationPolicy();
  const question = { ...event, kind: "question" as const, phase: "confirm" as const };
  expect(allow(question, settings, away)).toBe(false);
  const start = { ...question, id: "2", phase: "start" as const };
  expect(allow(start, settings, away)).toBe(false);
  allow.cancelPending({ ...settings, sound: true });
  expect(allow({ ...question, id: "2" }, settings, away)).toBe(true);
  expect(allow({ ...question, id: "2" }, settings, away)).toBe(false);
  expect(allow({ ...start, id: "3" }, settings, away)).toBe(false);
  expect(allow({ ...question, id: "3" }, settings, { focused: true, visible: true })).toBe(false);
});
test("extension grants, deduplication and burst limits are isolated by installation", () => {
  const allow = createNotificationPolicy();
  const extension = {
    id: "e",
    kind: "extension" as const,
    projectId: "p",
    extensionId: "tools.planner",
    sourceId: "installed",
    target: { type: "ticket", id: "42" },
    title: "Review",
    dedupeKey: "one",
  };
  const granted = { ...settings, extensions: ["installed", "second"] };
  expect(allow(extension, settings, away)).toBe(false);
  expect(allow({ ...extension, id: "visible" }, { ...granted, mode: "always" }, { focused: true, visible: true })).toBe(
    false,
  );
  expect(allow({ ...extension, id: "1" }, granted, away)).toBe(true);
  expect(allow({ ...extension, id: "2" }, granted, away)).toBe(false);
  for (let i = 3; i < 7; i++)
    expect(allow({ ...extension, id: String(i), dedupeKey: String(i) }, granted, away)).toBe(true);
  expect(allow({ ...extension, id: "7", dedupeKey: "7" }, granted, away)).toBe(false);
  expect(allow({ ...extension, id: "8", sourceId: "second" }, granted, away)).toBe(true);
});
test("briefly viewing a pending input or changing preferences cancels the alert", () => {
  const allow = createNotificationPolicy();
  for (const id of ["view", "off"]) {
    const start = { ...event, id, kind: "approval" as const, phase: "start" as const };
    allow(start, settings, away);
    if (id === "view") allow(start, settings, { focused: true, visible: true });
    else allow.cancelPending();
    expect(allow({ ...start, phase: "confirm" }, settings, away)).toBe(false);
  }
});
