export interface Person {
  id: string;
  name: string;
}

export interface Agent {
  id: string;
  name: string;
  icon: string;
  detail: string;
  /** Agents run on one device. Only its owner can mention them. */
  owner: string;
}

export interface Comment {
  id: string;
  author: string;
  body: string;
  replyToId?: string;
  /** The agent this comment started, and what happened. */
  agent?: { id: string; state: "working" | "answered" | "failed" };
}

export const people: Person[] = [
  { id: "sam", name: "Sam Rivera" },
  { id: "jordan", name: "Jordan Lee" },
  { id: "noor", name: "Noor Haddad" },
];

export const agents: Agent[] = [
  { id: "claude", name: "Claude Code", icon: "bot", detail: "New session", owner: "sam" },
  { id: "codex", name: "Codex", icon: "bot", detail: "New session", owner: "sam" },
  { id: "supervisor", name: "Supervisor", icon: "bot-message-square", detail: "Project agent", owner: "sam" },
  { id: "jordan-codex", name: "Codex", icon: "bot", detail: "New session", owner: "jordan" },
];

export const initialComments: Comment[] = [
  { id: "first", author: "jordan", body: "Focus jumps to the page top after the dialog closes." },
];

const mentionPattern = new RegExp(`(@(?:${[...people, ...agents].map((item) => item.name).join("|")}))(?!\\w)`, "g");

/** Splits a comment into text and mention labels. The real feature reads mention links, not names. */
export const mentionParts = (body: string) => body.split(mentionPattern);

export const mentionedPeople = (body: string) => {
  const labels = new Set(mentionParts(body));
  return people.filter((person) => labels.has(`@${person.name}`));
};

export const mentionedAgent = (body: string, viewer: string) => {
  const labels = new Set(mentionParts(body));
  return agents.find((agent) => agent.owner === viewer && labels.has(`@${agent.name}`));
};
