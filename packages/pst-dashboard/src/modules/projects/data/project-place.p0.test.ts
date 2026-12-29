import { expect, test } from "bun:test";
import type { AccountStatus } from "@pstdio/sdk/client";
import { canChangePlace, isPlacePaused, ownedTeams, projectMovingTo, projectPlace } from "./project-place";

const team = (accountId: string, role: "owner" | "member", relay = true) => ({
  accountId,
  name: accountId,
  role,
  features: { relay },
});
const account = {
  login: { accountId: "person" },
  features: { relay: true },
  cloudProjectsLoaded: true,
  cloudProjects: ["journal"],
  teamProjects: { website: "studio", brief: "client" },
  teamProjectOwners: { website: "studio", brief: "client", paused: "client" },
  teamAccounts: [team("studio", "owner"), team("client", "member")],
} as unknown as AccountStatus;

test("a project is in the team or on the devices where Cloud lists it, and otherwise only here", () => {
  expect(["website", "journal", "paused", "scratchpad"].map((id) => projectPlace(account, id))).toEqual([
    "studio",
    "you",
    "device",
    "device",
  ]);
  expect(projectPlace(undefined, "journal")).toBe("device");
});

test("a project that Cloud still moves stays in its place, on every device of the person", () => {
  const moving = { ...account, movingProjects: { website: "person", journal: "studio" } } as AccountStatus;
  const ids = ["website", "journal", "scratchpad"];
  expect(ids.map((id) => projectMovingTo(moving, id))).toEqual(["you", "studio", undefined]);
  expect(ids.map((id) => projectPlace(moving, id))).toEqual(["studio", "you", "device"]);
  expect(projectMovingTo(undefined, "journal")).toBeUndefined();
});

test("a project without Cloud access is paused in its place and does not look local", () => {
  const paused = {
    ...account,
    cloudProjects: [],
    teamProjects: {},
    pausedProjects: { journal: "person", website: "studio", brief: "client" },
  } as unknown as AccountStatus;
  const ids = ["journal", "website", "brief", "scratchpad"];
  expect(ids.map((id) => projectPlace(paused, id))).toEqual(["you", "studio", "client", "device"]);
  expect(ids.map((id) => isPlacePaused(paused, id))).toEqual([true, true, true, false]);
});

test("only the owner of a project's team can change its place", () => {
  expect(ownedTeams(account).map(({ accountId }) => accountId)).toEqual(["studio"]);
  const allowed = ["website", "journal", "scratchpad", "brief", "paused"].filter((id) => canChangePlace(account, id));
  expect(allowed).toEqual(["website", "journal", "scratchpad"]);
});

test("the place cannot change before Cloud has answered, after sign-out or without Cloud access", () => {
  for (const change of [
    { login: null },
    { signInRequired: true },
    { cloudProjectsLoaded: false },
    { features: { relay: false }, teamAccounts: [] },
  ])
    expect(canChangePlace({ ...account, ...change } as AccountStatus, "scratchpad")).toBe(false);
  // Access through an owned team is enough.
  expect(canChangePlace({ ...account, features: { relay: false } } as AccountStatus, "scratchpad")).toBe(true);
});

test("a team project counts as the team's until that team has answered, and nobody can move it", () => {
  for (const change of [
    { cloudProjectsLoaded: false, teamProjects: undefined, teamAccounts: undefined },
    { teamProjectsLoaded: false, teamProjects: { brief: "client" } },
  ]) {
    const waiting = { ...account, ...change } as AccountStatus;
    expect(["website", "journal", "scratchpad"].map((id) => projectPlace(waiting, id))).toEqual([
      "studio",
      "you",
      "device",
    ]);
    expect(canChangePlace(waiting, "website")).toBe(false);
  }
});
