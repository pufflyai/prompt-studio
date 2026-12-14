import { Button, Field, HStack, IconButton, Stack, Text, Textarea } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { ChevronDown, Plus, X } from "lucide-react";
import { BookAcceptance } from "./book-acceptance";
import { RuleTag } from "./book-resource-tag";
import { type Proposal, ruleRefs } from "./decisions";
import type { Rule } from "./model";

interface Props {
  canonical?: boolean;
  rules: Rule[];
  proposal: Proposal;
  onRule: (ref: string) => void;
  edit?: (p: Proposal) => void;
}
export function LinkedRules({ rules, proposal: p, onRule, edit, canonical }: Props) {
  const rule = canonical && rules.find((r) => r.ref === p.ref);
  const links = rule ? [...new Set([...rule.governing, ...rule.related])] : ruleRefs(p);
  if (!links.length && !edit && !rule) return null;
  const update = (refs: string[]) => {
    const [ref = "", ...rest] = refs;
    edit?.({ ...p, ref, refs: rest, conflict: ref === p.ref ? p.conflict : "" });
  };
  return (
    <Stack gap="sm">
      <HStack gap="xs" flexWrap="wrap">
        {links.map((ref) => (
          <HStack key={ref} gap="0">
            <RuleTag reference={ref} title={rules.find((r) => r.ref === ref)?.title} onOpen={onRule} />
            {edit && (
              <IconButton
                aria-label={`Remove ${ref}`}
                size="2xs"
                variant="ghost"
                onClick={() => update(links.filter((id) => id !== ref))}
              >
                <X />
              </IconButton>
            )}
          </HStack>
        ))}
        {edit && (
          <SearchableMenu
            lazyMount
            trigger={
              <Button size="xs" variant="ghost">
                <Plus />
                Link rule
              </Button>
            }
            searchPlaceholder="Find a rule…"
            emptyState="No matching rule"
            items={rules
              .filter((rule) => !links.includes(rule.ref))
              .map((rule) => ({
                id: rule.ref,
                label: `${rule.ref}  ${rule.title}`,
                onSelect: () => update([...links, rule.ref]),
              }))}
          />
        )}
      </HStack>
      {rule && <BookAcceptance conditions={rule.acceptance} />}
      {edit && links.length > 0 && (
        <Conflict
          rules={rules}
          proposal={p}
          edit={edit}
          choose={(ref) => update([ref, ...links.filter((id) => id !== ref)])}
        />
      )}
    </Stack>
  );
}
function Conflict({
  rules,
  proposal: p,
  edit,
  choose,
}: {
  rules: Rule[];
  proposal: Proposal;
  edit: (p: Proposal) => void;
  choose: (ref: string) => void;
}) {
  const rule = rules.find((row) => row.ref === p.ref);
  const links = ruleRefs(p);
  return (
    <Field.Root invalid={Boolean(p.conflict) && rule?.statement.split(p.conflict).length !== 2}>
      <HStack>
        <Field.Label>Conflicting text</Field.Label>
        {links.length > 1 ? (
          <SearchableMenu
            lazyMount
            showSearch={false}
            trigger={
              <Button size="xs" variant="ghost">
                {p.ref}
                <ChevronDown />
              </Button>
            }
            items={links.map((ref) => ({
              id: ref,
              label: ref,
              isSelected: ref === p.ref,
              onSelect: () => choose(ref),
            }))}
            searchPlaceholder="Rule"
            emptyState="No rule"
          />
        ) : (
          <Text textStyle="label/S/regular">{p.ref}</Text>
        )}
      </HStack>
      <Textarea
        size="sm"
        rows={1}
        placeholder="Optional"
        value={p.conflict}
        onChange={(event) => edit({ ...p, conflict: event.target.value })}
      />
      <Field.ErrorText>Quote a unique part of the selected rule.</Field.ErrorText>
    </Field.Root>
  );
}
