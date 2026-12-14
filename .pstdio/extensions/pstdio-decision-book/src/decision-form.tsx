import { Button, Field, HStack, Input, Stack, Text, Textarea } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { LinkedRules } from "./decision-rules";
import {
  authorities,
  categories,
  currentAlternative,
  type Decision,
  isVisual,
  type Proposal,
  proposalSchema,
} from "./decisions";
import type { Rule } from "./model";

interface Props {
  item: Decision;
  onCancel: () => void;
  onPropose: (proposal: Proposal) => void;
  rules: Rule[];
  busy: boolean;
  onRule: (ref: string) => void;
}
export function seedProposal(item: Decision): Proposal {
  const prior = item.history[0]?.type === "audit" ? item.history[0] : undefined;
  if (item.proposal) return { ...item.proposal, context: item.proposal.context ?? item.description ?? "" };
  return {
    question: item.idea,
    category: "Behavior",
    context: item.description ?? prior?.source.context ?? "",
    domain: prior?.source.domain ?? "General",
    choice: prior?.feedback || prior?.source.choice || "",
    alternative: currentAlternative(item) ?? "",
    rationale: prior?.source.rationale ?? "",
    pullRequests: prior?.source.pullRequest ? [prior.source.pullRequest] : [],
    ref: prior?.source.ref ?? "",
    conflict: "",
    canvas: "",
  };
}
export function DecisionForm({ item, onCancel, onPropose, rules, busy, onRule }: Props) {
  const [p, set] = useState<Proposal>(() => seedProposal(item));
  const domains = [
    ...new Set([
      p.domain ?? "General",
      "General",
      "Chat",
      "Editor",
      "Navigation",
      "Planner",
      "Search",
      "Extensions",
      "Workspaces",
      "Testing",
      "Releases",
    ]),
  ].sort();
  const rule = rules.find((r) => r.ref === p.ref);
  const valid =
    proposalSchema.safeParse(p).success &&
    /\S\s+so that\s+\S/i.test(p.choice) &&
    (!isVisual(p) || p.canvas.endsWith(".canvas.tsx")) &&
    (!p.conflict || rule?.statement.split(p.conflict).length === 2);
  return (
    <Stack gap="md">
      <HStack flexWrap="wrap">
        <SearchableMenu
          lazyMount
          showSearch={false}
          trigger={
            <Button size="sm" variant="outline" disabled={isVisual(p) || !!p.canvas}>
              {isVisual(p) || p.canvas ? "Human approval" : (p.authority ?? "Human approval")}
              <ChevronDown />
            </Button>
          }
          items={authorities.map((label) => ({
            id: label,
            label,
            isSelected: (p.authority ?? "Human approval") === label,
            onSelect: () => set({ ...p, authority: label }),
          }))}
          searchPlaceholder="Authority"
          emptyState="No options"
        />
        <SearchableMenu
          lazyMount
          showSearch={false}
          trigger={
            <Button size="sm" variant="outline">
              {p.category}
              <ChevronDown />
            </Button>
          }
          searchPlaceholder="Decision type"
          emptyState="No types"
          items={categories.map((category) => ({
            id: category,
            label: category,
            isSelected: category === p.category,
            onSelect: () => set({ ...p, category, authority: "Human approval" }),
          }))}
        />
        <SearchableMenu
          lazyMount
          trigger={
            <Button size="sm" variant="outline" maxW="full" minW="0" aria-label="Domain">
              <Text as="span" truncate>
                {p.domain ?? "General"}
              </Text>
              <ChevronDown />
            </Button>
          }
          items={domains.map((domain) => ({
            id: domain,
            label: domain,
            isSelected: (p.domain ?? "General") === domain,
            onSelect: () => set({ ...p, domain }),
          }))}
          searchPlaceholder="Domain"
          emptyState="No matching domain"
        />
      </HStack>
      <ProposalText proposal={p} edit={set} />
      <Field.Root invalid={!proposalSchema.shape.pullRequests.safeParse(p.pullRequests).success}>
        <Field.Label>Related pull requests</Field.Label>
        <Input
          size="sm"
          value={p.pullRequests?.join(",") ?? ""}
          placeholder="GitHub links separated by commas"
          onChange={(e) => set({ ...p, pullRequests: e.target.value ? e.target.value.split(",") : [] })}
        />
        <Field.ErrorText>Enter up to 12 complete GitHub pull request links.</Field.ErrorText>
      </Field.Root>
      <Field.Root required={isVisual(p)}>
        <Field.Label>Canvas preview{isVisual(p) ? " (required)" : ""}</Field.Label>
        <Input
          value={p.canvas}
          placeholder="src/design.canvas.tsx"
          onChange={(e) => set({ ...p, canvas: e.target.value, authority: "Human approval" })}
        />
      </Field.Root>
      <LinkedRules proposal={p} edit={set} rules={rules} onRule={onRule} />
      <HStack justify="end" flexWrap="wrap">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => {
            set(seedProposal(item));
            onCancel();
          }}
        >
          Cancel
        </Button>
        <Button variant="solid" size="sm" disabled={!valid || busy} onClick={() => onPropose(p)}>
          Save for review
        </Button>
      </HStack>
    </Stack>
  );
}

function ProposalText({ proposal: p, edit }: { proposal: Proposal; edit: (value: Proposal) => void }) {
  return (
    <>
      {(["question", "context", "choice", "rationale", "alternative"] as const).map((field, index) => (
        <Field.Root
          key={field}
          required={index < 3}
          invalid={field === "choice" && !!p.choice && !/\S\s+so that\s+\S/i.test(p.choice)}
        >
          <Field.Label>{["Decision title", "Context", "Description", "Tradeoffs", "Alternatives"][index]}</Field.Label>
          <Textarea
            size="sm"
            rows={[1, 3, 2, 2, 2][index]}
            maxLength={4000}
            value={p[field] ?? ""}
            onChange={(e) => edit({ ...p, [field]: e.target.value })}
          />
          {field === "alternative" && p.alternative && (
            <Button size="xs" variant="ghost" onClick={() => edit({ ...p, alternative: "" })}>
              Discard alternative
            </Button>
          )}
          {field === "choice" && <Field.ErrorText>Include the outcome after “so that”.</Field.ErrorText>}
        </Field.Root>
      ))}
    </>
  );
}
