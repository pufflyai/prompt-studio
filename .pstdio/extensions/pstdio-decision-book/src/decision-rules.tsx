import { HStack, Stack } from "@chakra-ui/react";
import { BookAcceptance } from "./book-acceptance";
import { RuleTag } from "./book-resource-tag";
import { type Proposal, ruleRefs } from "./decisions";
import type { Rule } from "./model";

interface Props {
  canonical?: boolean;
  rules: Rule[];
  proposal: Proposal;
  onRule: (ref: string) => void;
}
export function LinkedRules({ rules, proposal: p, onRule, canonical }: Props) {
  const rule = canonical && rules.find((r) => r.ref === p.ref);
  const links = rule ? [...new Set([...rule.governing, ...rule.related])] : ruleRefs(p);
  if (!links.length && !rule) return null;
  return (
    <Stack gap="sm">
      <HStack gap="xs" flexWrap="wrap">
        {links.map((ref) => (
          <RuleTag key={ref} reference={ref} title={rules.find((r) => r.ref === ref)?.title} onOpen={onRule} />
        ))}
      </HStack>
      {rule && <BookAcceptance conditions={rule.acceptance} />}
    </Stack>
  );
}
