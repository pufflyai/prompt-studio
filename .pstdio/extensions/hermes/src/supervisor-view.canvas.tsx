import { Box, Text } from "@chakra-ui/react";
import { useState } from "react";
import { type Message, projectActivity, type Thread } from "./shared";
import { Composer, SupervisorShell, Transcript } from "./supervisor-view";

export default { title: "Project Planning/Hermes Supervisor", fullscreen: true };

const sample: Thread = { id: "sample", title: "Prepare the first release" };
const initialMessages: Message[] = [
  { id: "first", role: "user", text: "Which checks should I run before the release?", time: "2026-01-03T10:00:00Z" },
  {
    id: "second",
    role: "hermes",
    text: "Run the release smoke test and verify the published packages.",
    time: "2026-01-03T10:01:00Z",
  },
];

export const Supervisor = () => {
  const [threads, setThreads] = useState([sample]);
  const [active, setActive] = useState<string>();
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<Record<string, Message[]>>({ [sample.id]: initialMessages });
  const activity = active === projectActivity;
  const messages: Message[] = activity
    ? [
        {
          id: "activity",
          role: "activity",
          text: "PS-42 · Verify published packages moved to Done.",
          time: "2026-01-03T10:02:00Z",
        },
      ]
    : (history[active ?? ""] ?? []);
  return (
    <Box h="full" minH="400px">
      <SupervisorShell threads={threads} active={active} select={setActive}>
        <Text px="md" py="sm" borderBottomWidth="1px" borderColor="border.subtle" textStyle="label/L">
          {activity ? "Project activity" : (threads.find(({ id }) => id === active)?.title ?? "New thread")}
        </Text>
        <Transcript key={active} messages={messages} />
        {!activity && (
          <Composer
            message={message}
            onChange={setMessage}
            ready
            sending={false}
            send={() => {
              const id = active ?? crypto.randomUUID();
              if (!active) setThreads((previous) => [{ id, title: message.slice(0, 68) }, ...previous]);
              setHistory((previous) => ({
                ...previous,
                [id]: [
                  ...(previous[id] ?? []),
                  { id: crypto.randomUUID(), role: "user", text: message, time: new Date().toISOString() },
                ],
              }));
              setActive(id);
              setMessage("");
            }}
          />
        )}
      </SupervisorShell>
    </Box>
  );
};
