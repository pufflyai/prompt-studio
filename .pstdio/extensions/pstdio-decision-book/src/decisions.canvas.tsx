import "@pstdio/ui/style.css";
import { Stack } from "@chakra-ui/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import type { Audit } from "./audit";
import { DecisionDemo } from "./decision-demo";
import { tabProposal } from "./decisions";
import { bookFixture } from "./model.fixture";

const tickets: Audit[] = [
  {
    ticket: "PS-1514",
    commit: "0bff08c2f1e776f3f773622cd8a89f08ef19ef18",
    title: "What disappears first in a narrow ticket row?",
    choice:
      "Move ticket details into a (…) menu when space runs out so that the ticket title and keyboard focus stay visible.",
    rationale:
      "People can still identify a ticket, at the cost of one click to inspect properties. The book covers long names but leaves this priority open.",
    alternative: "Keep priority visible and collapse the remaining properties individually.",
    ref: "RB 4.A.8",
    assessment: "gap",
    approval: "before",
    evidence:
      "packages/ui/src/components/kanban-renderer/kanban-renderer-list-badges.tsx — Measured overflow switches the badge group to a focusable Show row properties button.",
    pullRequest: "https://github.com/pufflyai/prompt-studio/pull/2910",
    domain: "Planner",
    context:
      "A ticket is a request for work in Planner. Each row has a title and labels such as status and priority. When the list gets narrower, those labels can take all the space and leave two different tickets looking identical.",
  },
  {
    ticket: "PS-1514",
    commit: "0bff08c2f1e776f3f773622cd8a89f08ef19ef18",
    title: "How can a reader recover a clipped navigation label?",
    choice: "Show the full label on hover or keyboard focus so that people can read names that do not fit.",
    rationale:
      "The full name stays accessible without widening the sidebar. The book specifies shortening but leaves disclosure open.",
    alternative: "Wrap long labels onto a second line.",
    ref: "RB 4.A.8",
    assessment: "gap",
    approval: "review",
    evidence:
      "packages/canvas-tests/src/ui/ui/sidenav-tooltip.p1.spec.ts — Canvas checks clipped rows, focus, hover and menu access.",
    pullRequest: "https://github.com/pufflyai/prompt-studio/pull/2910",
    domain: "Navigation",
    context:
      "In a narrow sidebar, several long names can start with the same words. If only the first few words fit, a keyboard user needs a way to tell which page will open before selecting one.",
  },
];

export default { title: "Extensions/Decision Book/Ideas", fullscreen: true };
export function Ideas() {
  const { rules } = bookFixture();
  rules[0] = { ...rules[0], ref: tabProposal.ref, title: "Navigation and tabs", statement: tabProposal.conflict };
  rules[1] = {
    ...rules[1],
    ref: "RB 4.A.4",
    title: "Styling rules",
    statement: "Use shared interface components and theme styles.",
  };
  rules[2] = {
    ...rules[2],
    ref: "RB 4.A.7",
    title: "Interaction",
    statement: "Keep keyboard focus on a visible control when the layout changes.",
  };
  rules.push({
    ...rules[0],
    ref: "RBE 23.A.5",
    title: "Retain authoring drafts",
    statement: "Keep unfinished rule edits available after the editor closes.",
  });
  rules.push({
    ...rules[0],
    ref: "RB 4.A.8",
    title: "Responsive layouts",
    statement: "Keep navigation and ticket titles readable in narrow panels.",
  });
  return (
    <ChakraProvider value={psTheme}>
      <Stack h="100dvh" bg="bg" color="fg">
        <DecisionDemo rules={rules} audit={tickets} />
      </Stack>
    </ChakraProvider>
  );
}
