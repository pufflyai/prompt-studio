import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Choices } from "./decision-details";
import type { Review } from "./reviews";

const render = (props: ComponentProps<typeof Choices>) =>
  renderToStaticMarkup(
    <ChakraProvider value={defaultSystem}>
      <Choices {...props} />
    </ChakraProvider>,
  );

test("tradeoffs and alternatives appear only when recorded", () => {
  const empty = render({ rationale: "", alternative: " ", switchTo: () => {}, discard: () => {} });
  for (const text of ["Tradeoffs", "Alternatives", "recorded", "Discard"]) expect(empty).not.toContain(text);

  const tradeoffs = render({ rationale: "Costs a click" });
  expect(tradeoffs).toContain("Costs a click");
  expect(tradeoffs).not.toContain("Alternatives");

  const alternatives = render({ alternative: "Keep the menu", discard: () => {} });
  expect(alternatives).toContain("Keep the menu");
  expect(alternatives).toContain("Discard alternative");
  expect(alternatives).not.toContain("Tradeoffs");
});

test("only the open idea with a waiting review shows the review form", async () => {
  const { DecisionBoard } = await import("./decision-board");
  const { capture } = await import("./decisions");
  const item = { ...capture("D-003", "w", "One idea"), group: "Workbench" as const };
  const review = {
    id: "r",
    workspaceId: "w",
    decision: item.id,
    context: "Decide before launch",
    at: "2026-01-03T00:00:00Z",
  };
  const page = (reviews: Review[]) =>
    renderToStaticMarkup(
      <ChakraProvider value={defaultSystem}>
        <DecisionBoard
          workspaceId="w"
          record={item}
          items={[item]}
          rules={[]}
          busy={false}
          reviews={reviews}
          answer={async () => {}}
          change={async () => {}}
          inspect={async () => ""}
          onRule={() => {}}
          capture={async () => item}
        />
      </ChakraProvider>,
    );
  expect(page([review])).toContain("Submit");
  expect(page([review])).toContain("Category");
  expect(page([review])).toContain("Workbench");
  expect(page([review])).toContain("IDEA-003");
  expect(page([{ ...review, decision: "D-004" }])).not.toContain("Submit");
  expect(page([{ ...review, answer: { choice: "other", feedback: "Later", at: review.at } }])).not.toContain("Submit");
});

test("a conflict with a proposed rule uses its idea label in the warning and references", async () => {
  const { DecisionBoard } = await import("./decision-board");
  const { tabExample } = await import("./tabs.fixture");
  const { bookFixture } = await import("./model.fixture");
  const item = tabExample("D-104", "w");
  const rule = { ...bookFixture().rules[0], ref: item.proposal!.ref, status: "proposed" as const };
  const page = renderToStaticMarkup(
    <ChakraProvider value={defaultSystem}>
      <DecisionBoard
          workspaceId="w"
        record={item}
        items={[item]}
        rules={[rule]}
        busy={false}
        change={async () => {}}
        inspect={async () => ""}
        onRule={() => {}}
        capture={async () => item}
      />
    </ChakraProvider>,
  );
  expect(page).toContain("Conflicts with IDEA-005");
  expect(page).not.toContain("Conflicts with D-005");
});

test("only Ideas starts ungrouped and review requests add no indicator to the list", async () => {
  const { DecisionBoard } = await import("./decision-board");
  const { advance, capture } = await import("./decisions");
  const idea = capture("D-003", "w", "One idea");
  const decision = advance(capture("D-004", "w", "One decision"), { type: "approve" });
  const list = (view: "Ideas" | "Decisions") =>
    renderToStaticMarkup(
      <ChakraProvider value={defaultSystem}>
        <DecisionBoard
          workspaceId="w"
          view={view}
          items={[idea, decision]}
          rules={[]}
          busy={false}
          reviews={[{ id: "r", workspaceId: "w", decision: idea.id, context: "Review", at: "2026-01-03T00:00:00Z" }]}
          change={async () => {}}
          inspect={async () => ""}
          onRule={() => {}}
          capture={async () => idea}
        />
      </ChakraProvider>,
    );
  const decisions = list("Decisions");
  expect(decisions).toContain("Category · Unassigned");
  expect(decisions).toContain("Collapse all");
  expect(decisions).toContain("Workbench");
  const ideas = list("Ideas");
  expect(ideas).not.toContain("Workbench");
  expect(ideas).not.toContain("Collapse all");
  expect(ideas).not.toContain("Needs review");
});

test("Ideas shows the number of entries for each filter choice before filtering", async () => {
  const { ideaOptions } = await import("./idea-display");
  const options = ["Active", "Discarded"].map((value) => ({ value, label: value }));
  const status = { id: "status", label: "Status", type: { kind: "enum" as const, options } };
  const rows = ["Active", "Discarded", "Active"].map((status) => ({ attributes: { status } }));
  expect(ideaOptions(status, rows)).toEqual([
    { ...options[0], count: 2 },
    { ...options[1], count: 1 },
  ]);
});

test("an unavailable idea filter value cannot hide the remaining ideas", async () => {
  const { activeIdeaFilter } = await import("./idea-display");
  const options = [{ value: "Planner", label: "Planner" }];
  const fields = [{ id: "domain", label: "Domain", type: { kind: "enum" as const, options } }];
  const missing = { attributeId: "domain", condition: "is-any-of" as const, value: ["Editor"] };
  const valid = { ...missing, value: ["Planner"] };
  const group = { conjunction: "and" as const, rules: [missing, valid] };
  const filter = { ...group, groups: [group] };
  const active = activeIdeaFilter(filter, fields);
  expect(active.filter.rules).toEqual([valid]);
  expect(active.filter.groups?.[0].rules).toEqual([valid]);
  expect(active.unavailable).toEqual(["Editor"]);
  expect(filter.rules).toHaveLength(2);
});
