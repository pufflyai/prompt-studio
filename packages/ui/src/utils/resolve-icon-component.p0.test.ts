import { expect, test } from "bun:test";
import * as lucide from "lucide-react";
import { Palette, UserRoundKey } from "lucide-react";
import { resolveIconComponent } from "./resolve-icon-component";

test("preserves exported icon aliases", () => {
  expect(resolveIconComponent("PaletteIcon")).toBe(Palette);
});

test("resolves shared icon names without accepting library helper exports", () => {
  expect(resolveIconComponent("palette")).toBe(Palette);
  expect(resolveIconComponent("user-round-key")).toBe(UserRoundKey);
  expect(resolveIconComponent("icons")).toBeUndefined();
  expect(resolveIconComponent("createLucideIcon")).toBeUndefined();
  expect(resolveIconComponent("unknown-extension-icon")).toBeUndefined();
});

test("resolves every exported Lucide icon spelling to the same component", () => {
  const valid = new Set<unknown>(Object.values(lucide.icons));
  const missing = Object.entries(lucide)
    .filter(([name, component]) => valid.has(component) && resolveIconComponent(name) !== component)
    .map(([name]) => name);
  expect(missing).toEqual([]);
});

test("supports historic names without exposing helpers or invented spellings", () => {
  expect(resolveIconComponent("alert-triangle")).toBe(lucide.TriangleAlert);
  expect(resolveIconComponent("LucideAlertTriangle")).toBe(lucide.TriangleAlert);
  expect(resolveIconComponent("AlertTriangleIcon")).toBe(lucide.TriangleAlert);
  for (const name of ["constructor", "__proto__", "toString", "Icon", "PaletteIconIcon", "LucidePaletteIcon"]) {
    expect(resolveIconComponent(name)).toBeUndefined();
  }
});
