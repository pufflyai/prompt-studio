import { Button, HStack, Link, Text } from "@chakra-ui/react";
import { Link2 } from "lucide-react";
import { RuleTag } from "./book-resource-tag";
import type { Props } from "./decision-card";
import { Section } from "./decision-details";
import { PullRequests } from "./decision-links";
import { auditOf, decisionId, descriptionOf, titleOf } from "./decision-list";
import { precedents, ruleRefs } from "./decisions";
import { ruleLabel } from "./model";

export function References({ rules, item, items, onRule, review, conflicts }: Props) {
  const p = item.proposal;
  const audit = auditOf(item);
  const rule = item.canonical && rules.find((r) => r.ref === item.id);
  const refs = rule ? [...rule.governing, ...rule.related] : ruleRefs(p);
  if (audit) refs.push(audit.ref);
  const linked = new Set((rule ? [item.id] : refs).flatMap((ref) => precedents(items, ref).map((row) => row.id)));
  for (const conflict of conflicts) if (conflict.other) linked.add(conflict.other.id);
  const related = items.filter((row) => row.id !== item.id && linked.has(row.id));
  const content = [
    titleOf(item),
    descriptionOf(item),
    p?.context,
    p?.rationale,
    p?.alternative,
    audit?.context,
    audit?.rationale,
    audit?.alternative,
  ].join(" ");
  const links = [...content.matchAll(/\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g)];
  if (
    !refs.length &&
    !related.length &&
    !links.length &&
    !audit?.pullRequest &&
    !p?.pullRequests?.length
  )
    return null;
  return (
    <Section label="References" icon={Link2}>
      <HStack gap="xs" flexWrap="wrap">
        {[...new Set(refs)].map((ref) => {
          const target = rules.find((r) => r.ref === ref);
          return (
            <RuleTag key={ref} reference={target ? ruleLabel(target) : ref} title={target?.title} onOpen={() => onRule(ref)} />
          );
        })}
        {related.map((row) => (
          <Button key={row.id} variant="outline" size="xs" maxW="full" onClick={() => review(row)}>
            <Text truncate>
              {decisionId(row)} · {titleOf(row)}
            </Text>
          </Button>
        ))}
      </HStack>
      <PullRequests urls={[...(audit?.pullRequest ? [audit.pullRequest] : []), ...(p?.pullRequests ?? [])]} />
      {links.map(([match, label, url]) => (
        <Link key={match} href={url} target="_blank" rel="noopener noreferrer" variant="underline">
          {label}
        </Link>
      ))}
    </Section>
  );
}
