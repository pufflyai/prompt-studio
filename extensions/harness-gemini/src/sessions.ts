import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Gemini's --list-sessions can trigger summary generation. Inspect only local headers and the first prompt.
const describe = async (path: string) => {
  const file = Bun.file(path);
  const lines = (await file.slice(0, 65536).text()).split("\n");
  const header = JSON.parse(lines[0]);
  if (header.kind && header.kind !== "main") return;
  if (typeof header.sessionId !== "string" || !/^[-\w]+$/.test(header.sessionId)) return;
  for (const line of lines.slice(1)) {
    if (!line) continue;
    const entry = JSON.parse(line);
    if (entry.type !== "user") continue;
    const text = typeof entry.content === "string" ? entry.content : entry.content?.[0]?.text;
    if (!text || text.startsWith("<session_context>")) continue;
    return {
      agentSessionId: header.sessionId,
      title: text.slice(0, 120),
      updatedAt: new Date(file.lastModified).toISOString(),
    };
  }
};

export const listGeminiSessions = async (cwd?: string, home = join(homedir(), ".gemini")) => {
  if (!cwd) return { sessions: [] };
  try {
    const { projects } = JSON.parse(await readFile(join(home, "projects.json"), "utf8"));
    const id = projects[resolve(cwd)];
    if (typeof id !== "string" || !/^[-\w.]+$/.test(id) || id === ".." || id === ".") return { sessions: [] };
    const directory = join(home, "tmp", id);
    if ((await readFile(join(directory, ".project_root"), "utf8")).trim() !== resolve(cwd)) return { sessions: [] };
    const chats = join(directory, "chats");
    const sessions = [];
    for (const entry of await readdir(chats, { withFileTypes: true })) {
      if (!entry.isFile() || !/^session-.*\.jsonl$/.test(entry.name)) continue;
      const info = await describe(join(chats, entry.name)).catch(() => undefined);
      if (info) sessions.push(info);
    }
    return { sessions: sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { sessions: [] };
    throw error;
  }
};
