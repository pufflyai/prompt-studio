import { Stack, Text } from "@chakra-ui/react";
import { useCallback, useState } from "react";
import type { ReferenceSearch } from "../../components/rich-text/shared/reference-context";
import { ActivityComposer } from "./activity-composer";
import { agents, mentionedAgent, people } from "./mention-data";
import { MentionSearchContext } from "./reference-menu-plugin";

interface MentionComposerProps {
  viewer: string;
  shared: boolean;
  placeholder: string;
  autoFocus?: boolean;
  onSubmit: (body: string) => void;
}

export const MentionComposer = (props: MentionComposerProps) => {
  const { viewer, shared, placeholder, autoFocus, onSubmit } = props;
  const [draft, setDraft] = useState("");
  const agent = mentionedAgent(draft, viewer);
  const agentId = agent?.id;
  const search = useCallback<ReferenceSearch>(
    async (query) => {
      const rows = [
        ...people
          .filter((person) => shared && person.id !== viewer)
          .map((person) => ({
            id: person.id,
            label: person.name,
            group: "People",
            icon: "user",
            detail: undefined,
          })),
        // A comment starts one agent, so the others leave the list once one is picked.
        ...agents
          .filter((item) => item.owner === viewer && !agentId)
          .map((item) => ({ ...item, label: item.name, group: "Agents" })),
      ];
      return rows
        .filter((row) => row.label.toLowerCase().includes(query.toLowerCase()))
        .map((row) => ({ ...row, description: row.group, select: () => `@${row.label}` }));
    },
    [viewer, shared, agentId],
  );
  return (
    <MentionSearchContext value={search}>
      <Stack gap="2xs">
        <ActivityComposer
          variant="compact"
          value={draft}
          autoFocus={autoFocus}
          placeholder={placeholder}
          submitLabel={agent ? `Send and start ${agent.name}` : "Comment"}
          onChange={setDraft}
          onSubmit={(body) => {
            onSubmit(body);
            setDraft("");
          }}
        />
        <Text role="status" textStyle="label/S/regular" color="fg.muted" minH="1lh">
          {agent ? `${agent.name} starts on this computer when you send.` : null}
        </Text>
      </Stack>
    </MentionSearchContext>
  );
};
