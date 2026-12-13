import { Button, Dialog, Portal, Text } from "@chakra-ui/react";
import { AlertMessage, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { TabPreview } from "./adaptive-tabs";
import type { Audit } from "./audit";
import { DecisionBoard } from "./decision-board";
import { nextId } from "./decision-list";
import { advance, capture, type Decision, tabCanvas, tabExample } from "./decisions";
import type { Rule } from "./model";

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
  const proposal = advance(capture(`IDEA-${id}`, "demo", question), {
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
    ["RBE 23.A.5"],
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
    ["RBE 23.A.5"],
  );
  const review = advance(editor, {
    type: "submit",
    revision: "Example build 42",
    evidence: "Pressing Escape and reopening restored the text. Restarting the app lost it.",
  });
  return [
    drafts,
    tabExample("IDEA-103", "demo"),
    capture(
      "IDEA-102",
      "demo",
      "Preview a new screen before building it.",
      "Show a working design before an agent starts coding so that the team can check layout and behavior early.",
    ),

    example(
      101,
      "Search",
      "Search past decisions by ticket number.",
      "Include related ticket numbers in search so that someone investigating a change can find the original decision.",
      "Searching linked tickets improves discovery but may return more results.",
      "Provide a dedicated ticket filter so that search results stay focused.",
      "A ticket is a request for work in Planner. A developer investigating an old change may only know its ticket number, such as PS-1514. Today, searching the title alone can miss the decision if the wording changed.",
      3,
      undefined,
      [],
      true,
    ),
    capture(
      "IDEA-100",
      "demo",
      "Explain why an agent chose an alternative.",
      "Save the reason alongside each change so that the next reviewer can understand the choice.",
    ),

    review,
    example(
      95,
      "Navigation",
      "Open the last active workspace.",
      "Remember the workspace you last used so that you can continue where you left off.",
      "Faster startup makes it easier to overlook which project is open.",
      "Start at the project list so that people choose their workspace each time.",
      "A workspace contains a working copy of a project. Someone who closes Prompt Studio in the middle of a task must otherwise find that same copy among several similarly named projects when they return.",
      1,
    ),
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
      ["RB 4.A.4", "RB 4.A.7"],
    ),
    example(
      92,
      "Chat",
      "Queue follow-up messages by default.",
      "Queue messages sent with Enter so that the agent finishes its current answer first. To send a correction immediately, use Command+Enter on Mac or Ctrl+Enter elsewhere when the agent supports it.",
      "An accidental Enter leaves the current response intact. People have to learn a shortcut for urgent changes.",
      "Show separate buttons for sending now and queuing a message.",
      "In a chat with a coding agent, a person may type a second task while the agent is still working. Sending it immediately could interrupt the first task. A queue holds that message until the agent is ready.",
      8,
      2731,
    ),
    advance(
      example(
        87,
        "Editor",
        "Discard edits on close.",
        "Remove unsaved text on close so that nothing stays on disk.",
        "Closing by mistake loses work.",
        "Keep a temporary copy so that the text can be restored.",
        "The rule editor can hold private text before it is submitted. On shared computers a later user could see unfinished work from the previous session.",
        14,
      ),
      { type: "retire", feedback: "Accidental closures lost work." },
    ),
  ];
};
interface Props {
  rules: Rule[];
  audit?: Audit[];
  saved?: Decision[];
  persist?: (items: Decision[]) => void;
}
export function DecisionDemo({ rules, audit, saved, persist }: Props) {
  const [items, set] = useState<Decision[]>(saved ?? examples);
  const [detail, show] = useState<Rule | "tabs">();
  const [error, warn] = useState("");
  const save = (next: Decision[]) => {
    try {
      persist?.(next);
    } catch {
      warn("This browser could not save the demo. Changes will last until you reload.");
    }
    set(next);
  };
  const title = detail === "tabs" ? "Tab overflow preview" : detail?.title;
  return (
    <>
      {error && <AlertMessage status="error" title={error} onClose={() => warn("")} />}
      <DecisionBoard
        demo
        rules={rules}
        busy={false}
        items={items}
        initialAudit={audit}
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
          try {
            const next = advance(item, change);
            save(items.map((row) => (row.id === item.id ? next : row)));
          } catch (e) {
            warn(String(e));
            throw e;
          }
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
