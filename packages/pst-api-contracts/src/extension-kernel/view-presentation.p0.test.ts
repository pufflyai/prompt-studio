import { expect, test } from "bun:test";
import { isViewPresentation, type ViewNode, viewParts } from "./view-presentation";

test("every native view accepts its complete parts, in any order, once", () => {
  for (const [kind, names] of Object.entries(viewParts)) {
    if (kind === "card") continue;
    const layout = [...names].reverse();
    expect(isViewPresentation({ kind, layout })).toBe(true);
    expect(isViewPresentation({ kind, layout: [...layout, names[0]] })).toBe(false);
    expect(isViewPresentation({ kind, layout: layout.slice(1) })).toBe(false);
  }
});
test("reject unknown components, executable props, deep graphs and board cards on other views", () => {
  const layout = ["header", "editor"];
  let nested: ViewNode[] = layout;
  for (let i = 0; i < 7; i++) nested = [{ direction: "column", children: nested }];
  for (const input of [
    { kind: "file", layout: nested },
    { kind: "file", layout, card: viewParts.card },
    { kind: "file", layout: ["header", "session"] },
    { kind: "constructor", layout },
    { kind: "card", layout: viewParts.card },
    { kind: "file", layout: [{ direction: "row", onClick: "attack", children: layout }] },
    { kind: "file", layout, html: "<script>" },
    { kind: "chat", layout: [{ direction: "grid", children: viewParts.chat }] },
  ])
    expect(isViewPresentation(input)).toBe(false);
});
