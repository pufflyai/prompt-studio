import { Button, Dialog, Portal, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { DecisionShell } from "./decision-shell";
import { TabPreview } from "./tab-preview";
import type { Audit } from "../src/audit";
import { DecisionBoard } from "../src/decision-board";
import { nextId } from "../src/identities";
import { advance, capture, type Decision } from "../src/decisions";
import { tabCanvas, tabExample } from "../src/tabs.fixture";
import type { Rule } from "../src/model";
import type { Review } from "../src/reviews";

function example(
  id: number,
  domain: string,
  question: string,
  choice: string,
  rationale: string,
  alternative: string,
  context: string,
  days: number,
  pr?: number,
  refs: string[] = [],
  pending = false,
) {
  const proposal = advance(capture(`D-${String(id).padStart(3, "0")}`, "demo", question), {
    type: "propose",
    proposal: {
      question,
      context,
      refs: refs.slice(1),
      choice,
      rationale,
      alternative,
      domain,
      category: "Behavior",
      authority: "Human approval",
      conflict: "",
      canvas: "",
      ref: refs[0] ?? "",
      pullRequests: pr ? [`https://github.com/pufflyai/prompt-studio/pull/${pr}`] : [],
    },
  });
  const row = pending ? proposal : advance(proposal, { type: "approve" });
  const date = new Date();
  date.setDate(date.getDate() - days);
  return {
    ...row,
    createdAt: date.toISOString(),
    history: row.history.map((e) => ({ ...e, at: date.toISOString() })),
  };
}
const examples = () => {
  const drafts = example(
    104,
    "Editor",
    "Hide [drafts](#drafts) after 30 days.",
    "Move drafts that haven’t changed for 30 days into an archive so that recent work is easier to find.",
    "The editor stays tidy, but returning to an older draft takes one more step. People can still restore it from the archive.",
    "Keep every draft in the main list so that people can resume old work without opening an archive.",
    "When someone closes the rule editor without submitting a change, Decision Book keeps that unfinished work as a draft. People who edit many rules can end up looking through months of abandoned drafts to find the one they started yesterday.",
    1,
    2406,
    ["D-023"],
    true,
  );
  const editor = example(
    96,
    "Editor",
    "Keep unfinished edits when the editor closes.",
    "Save unfinished text until someone explicitly discards it so that closing the editor by mistake never loses work.",
    "Saving locally protects work on this device. It also leaves private text on disk.",
    "Ask before closing the editor so that people can choose whether to save the text.",
    "The rule editor opens in a dialog. Pressing Escape can close it while a reviewer is still writing a proposed change. Losing the text forces the reviewer to reconstruct the change from memory.",
    0,
    2406,
    ["D-023"],
  );
  const review = advance(editor, {
    type: "submit",
    revision: "Example build 42",
    evidence: "Pressing Escape and reopening restored the text. Restarting the app lost it.",
  });
  return [
    drafts,
    tabExample("D-103", "demo"),
    capture("D-102", "demo", "Preview a new screen before building it."),
    capture("D-101", "demo", "Search past decisions by ticket number."),
    capture("D-100", "demo", "Explain why an agent chose an alternative."),
    advance(review, { type: "fix", feedback: "Restarting the app lost the saved text." }),
    example(
      94,
      "Planner",
      "Keep ticket titles visible in narrow lists.",
      "Move the badges into a (…) menu before they crowd out the title so that people can still identify each request. When a badge with keyboard focus moves into the menu, move focus to the menu button.",
      "People can scan the list without opening each ticket. Checking a hidden property takes an extra click.",
      "Wrap the badges onto a second line so that every property stays visible. Taller rows leave less room for other tickets.",
      "Planner is where a team tracks work. Each request is called a ticket. Its row shows a title, such as “Fix sign-in on mobile”, followed by small labels called badges for details like status and priority.\n\nWhen someone opens a second panel beside the list, those badges can take up the entire row. Two tickets with the same status then look identical, forcing the reader to open each one to find the right task.",
      4,
      2910,
      ["D-004", "D-007"],
    ),
    advance(capture("D-087", "demo", "Discard edits on close."), { type: "discard" }),
  ];
};
interface Props {
  rules: Rule[];
  audit?: Audit[];
}
export function DecisionDemo({ rules, audit }: Props) {
  const [items, save] = useState<Decision[]>(examples);
  const [reviews, setReviews] = useState<Review[]>([
    {
      id: "demo-review",
      workspaceId: "demo",
      decision: "D-104",
      at: "2026-12-30T12:00:00.000Z",
      context: "The editor team needs to decide how long to keep an unfinished draft.",
      recommend: "accept",
    },
  ]);
  const [detail, show] = useState<Rule | "tabs">();
  const title = detail === "tabs" ? "Tab overflow preview" : detail?.title;
  return (
    <>
      <DecisionBoard
        workspaceId="demo"
        shell={DecisionShell}
        rules={rules}
        busy={false}
        items={items}
        initialAudit={audit}
        reviews={reviews}
        answer={async (review, item, answer) => {
          const at = new Date().toISOString();
          setReviews(reviews.map((row) => (row.id === review.id ? { ...row, answer: { ...answer, at } } : row)));
          if (answer.choice === "accept" || answer.choice === "discard") {
            const next = advance(item, { type: answer.choice === "accept" ? "approve" : "discard" });
            save(items.map((row) => (row.id === item.id ? next : row)));
          }
        }}
        onRule={(ref) => show(rules.find((rule) => rule.ref === ref))}
        inspect={async (item) => {
          if (item.proposal?.canvas !== tabCanvas) throw new Error("Only the tab example is bundled in this demo.");
          show("tabs");
          return "demo-preview";
        }}
        capture={async (idea, proposal, verdict, description) => {
          const entry = capture(nextId(items), "demo", idea, description);
          let next = entry;
          if (verdict) next = advance(entry, verdict);
          if (proposal) next = advance(entry, { type: "propose", proposal });
          save([next, ...items]);
          return next;
        }}
        change={async (item, change) => {
          const next = advance(item, change);
          save(items.map((row) => (row.id === item.id ? next : row)));
        }}
      />
      <Dialog.Root
        open={Boolean(detail)}
        onOpenChange={({ open }) => {
          if (!open) show(undefined);
        }}
        size="lg"
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>{title}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                {detail === "tabs" ? (
                  <TabPreview />
                ) : (
                  <ScrollArea maxH="md">
                    <Text whiteSpace="pre-wrap">{detail?.statement}</Text>
                  </ScrollArea>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" onClick={() => show(undefined)}>
                  Close
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
}
