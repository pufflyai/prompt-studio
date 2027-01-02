import { createReadStream } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

// The CLI also accepts "latest" and numeric selectors, which can resolve to a different conversation later.
export const checkGeminiId = (id: string) => {
  if (typeof id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw new Error("Provide the full Gemini session UUID.");
};

const prompt = (entry: { type?: string; content?: string | { text?: string }[] }) => {
  if (entry.type !== "user") return;
  const text = typeof entry.content === "string" ? entry.content : entry.content?.[0]?.text;
  if (typeof text === "string" && !text.startsWith("<session_context>")) return text.slice(0, 120);
};

type Header = { kind?: string; sessionId: string };
const summary = (header: Header, title?: string) => {
  if (!title || (header.kind && header.kind !== "main")) return;
  checkGeminiId(header.sessionId);
  return { agentSessionId: header.sessionId, title };
};

// Gemini's --list-sessions can trigger summary generation. Stop at the first public prompt in streaming logs.
const describe = async (path: string) => {
  if (path.endsWith(".json")) {
    const chat = JSON.parse(await readFile(path, "utf8"));
    for (const entry of chat.messages) {
      const title = prompt(entry);
      if (title) return summary(chat, title);
    }
    return;
  }
  const input = createReadStream(path);
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    let header: Header | undefined;
    for await (const line of lines) {
      if (!line) continue;
      const entry = JSON.parse(line);
      if (!header) {
        header = entry;
        continue;
      }
      const title = prompt(entry);
      if (title) return summary(header, title);
    }
  } finally {
    lines.close();
    input.destroy();
  }
};

const projectKey = (path: string) => (process.platform === "win32" ? resolve(path).toLowerCase() : resolve(path));

export const listGeminiSessions = async (cwd?: string, home = join(homedir(), ".gemini")) => {
  if (!cwd) return { sessions: [] };
  try {
    const { projects } = JSON.parse(await readFile(join(home, "projects.json"), "utf8"));
    const id = projects[projectKey(cwd)];
    if (typeof id !== "string" || !/^[-\w.]+$/.test(id) || id === ".." || id === ".") return { sessions: [] };
    const directory = join(home, "tmp", id);
    const marker = (await readFile(join(directory, ".project_root"), "utf8")).trim();
    if (!marker || projectKey(marker) !== projectKey(cwd)) return { sessions: [] };
    const chats = join(directory, "chats");
    // Gemini can leave the old JSON file next to the migrated JSONL transcript.
    const latest = new Map<string, { agentSessionId: string; title: string; updatedAt: string }>();
    for (const entry of await readdir(chats, { withFileTypes: true })) {
      if (!entry.isFile() || !/^session-.*\.jsonl?$/.test(entry.name)) continue;
      const path = join(chats, entry.name);
      const info = await describe(path).catch(() => undefined);
      if (!info) continue;
      const updatedAt = new Date(Bun.file(path).lastModified).toISOString();
      const previous = latest.get(info.agentSessionId);
      if (!previous || updatedAt > previous.updatedAt) latest.set(info.agentSessionId, { ...info, updatedAt });
    }
    return { sessions: [...latest.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { sessions: [] };
    throw error;
  }
};
