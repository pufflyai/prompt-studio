import { Database } from "bun:sqlite";
import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../../..");
export const sqliteEnv = {
  PSTDIO_DB_ENGINE: "sqlite",
  PSTDIO_DB_PATH: "",
  PSTDIO_ACCOUNT_FILE: "",
  PSTDIO_STORAGE_PATH: "",
  PSTDIO_EXTENSION_WEBVIEW_BUILDS: "0",
  PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify(
    ["pstdio-planner", "pstdio-notes"].map((name) => ({
      source: join(root, "extensions", name),
      skipInstall: true,
    })),
  ),
};
export type Request = <T>(path: string, body?: object) => Promise<T>;
export function apiRequest(origin: string, headers: Record<string, string> = {}): Request {
  return async <T>(path: string, body?: object) => {
    const result = await fetch(origin + path, {
      headers: { "content-type": "application/json", ...headers },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    if (!result.ok) throw Error(`${path} returned ${result.status} ${await result.text()}`);
    return (await result.json()) as T;
  };
}
export async function verifySqliteApplication(
  launch: (home: string, run: (request: Request) => Promise<void>) => Promise<void>,
) {
  const home = mkdtempSync(join(tmpdir(), "pstdio-sqlite-"));
  const folder = join(home, "project");
  mkdirSync(folder);
  try {
    let project = "",
      note = "",
      number = "";
    for (const fresh of [true, false]) {
      await launch(home, async (request) => {
        if (fresh) {
          const created = await request<{ id: string }>("/v1/projects", {
            name: "Demo",
            initial_workspace: { provider_id: "pstdio.root", params: { path: folder } },
          });
          project = created.id;
        }
        const path = `/v1/projects/${project}`;
        expect(await request(path)).toMatchObject({ name: "Demo" });
        const commandsPath = `${path}/extensions/commands`;
        const { commands } = await request<{ commands: { extensionId: string; id: string; localId: string }[] }>(
          commandsPath,
        );
        const invoke = async <T>(extension: string, name: string, params: object) => {
          const command = commands.find((c) => c.extensionId === extension && c.localId === name);
          if (!command) throw Error(`Missing command ${name}`);
          const { outcome } = await request<{ outcome: { ok: boolean; value: T } }>(
            `${commandsPath}/${encodeURIComponent(command.id)}/execute`,
            { params },
          );
          expect(outcome).toMatchObject({ ok: true });
          return outcome.value;
        };
        const list = (status: string) =>
          invoke<{ total: number; tickets: { shorthand: string; title: string }[] }>("pstdio.planner", "list-tickets", {
            status,
          });
        if (fresh) {
          note = (await invoke<{ id: string }>("pstdio.notes", "notes.create", { title: "Original note" })).id;
          await invoke("pstdio.notes", "notes.rename", { noteId: note, title: "Edited note" });
          const ticket = await invoke<{ id: string }>("pstdio.planner", "create-ticket", {
            content: "Original body",
          });
          const original = await list("Backlog");
          expect(original.total).toBe(1);
          number = original.tickets[0]!.shorthand;
          expect(number).toBeTruthy();
          await invoke("pstdio.planner", "update-ticket", {
            id: ticket.id,
            content: "Edited body",
            status: "In Progress",
          });
        }
        expect(await invoke("pstdio.notes", "notes.check-title", { noteId: note, title: "Edited note" })).toEqual({
          confirmed: true,
        });
        expect(await list("In Progress")).toMatchObject({
          total: 1,
          tickets: [{ shorthand: number, title: "Edited body" }],
        });
        expect((await list("Backlog")).total).toBe(0);
      });
      const database = new Database(join(home, "pstdio.db"), { readonly: true });
      try {
        expect(database.query("PRAGMA integrity_check").values()).toEqual([["ok"]]);
        expect(database.query("PRAGMA foreign_key_check").all()).toEqual([]);
        expect(database.query("SELECT id FROM projects").values()).toEqual([[project]]);
        expect(database.query("SELECT COUNT(*) AS n FROM records").values()[0]![0]).toBeGreaterThan(0);
      } finally {
        database.close();
      }
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
