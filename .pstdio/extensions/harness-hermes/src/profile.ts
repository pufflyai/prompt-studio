import { existsSync } from "node:fs";
import { appendFile, cp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Hermes keeps memory, skills, sessions and cron per profile. Each Prompt Studio project gets its own. */
export const hermesProfile = (projectId?: string) =>
  projectId ? `pstdio-${projectId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24)}` : "pstdio";

export const hermesHome = (env: Record<string, string | undefined> = process.env) =>
  env.HERMES_HOME || join(env.HOME || homedir(), ".hermes");

/**
 * Hermes refuses `-p <profile>` until the profile exists. Clone the user's active profile so the project
 * starts with their model, keys and logins (shared, not copied), then keeps its own memory and skills.
 */
export async function ensureProfile(
  profile: string,
  run: (args: string[]) => { exited: Promise<{ code: number | null }>; diagnostics(): string },
  home = hermesHome(),
) {
  if (existsSync(join(home, "profiles", profile))) return;
  const created = run(["profile", "create", profile, "--clone", "--no-alias"]);
  const { code } = await created.exited;
  if (code !== 0 && !existsSync(join(home, "profiles", profile)))
    throw new Error(`Could not create the Hermes profile ${profile}. ${created.diagnostics()}`);
}

/** Where the host installs project skills inside the session workspace (see the harness `skills.dir`). */
export const WORKSPACE_SKILLS_DIR = ".hermes/skills";
const SHARED_SKILLS_DIR = ".agents/skills";

/**
 * Copy the workspace's project skills into the profile's `skills/pstdio/<name>/` so Hermes lists them.
 * Hermes-written skills live in other categories and are left alone.
 */
export async function syncProfileSkills(cwd: string, profile: string, home = hermesHome()) {
  const target = join(home, "profiles", profile, "skills", "pstdio");
  // Workspaces provisioned before this harness was enabled only have the shared `.agents/skills` copy.
  let source = join(cwd, WORKSPACE_SKILLS_DIR);
  let names = await readdir(source, { withFileTypes: true }).catch(() => []);
  if (!names.length) {
    source = join(cwd, SHARED_SKILLS_DIR);
    names = await readdir(source, { withFileTypes: true }).catch(() => []);
  }
  const skills = names.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  await rm(target, { recursive: true, force: true });
  if (!skills.length) return [];
  await mkdir(target, { recursive: true });
  for (const name of skills) await cp(join(source, name), join(target, name), { recursive: true });
  return skills;
}

export const readEnvFile = async (path: string) => {
  const values = new Map<string, string>();
  const text = await readFile(path, "utf8").catch(() => "");
  for (const line of text.split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) values.set(match[1]!, match[2]!.replace(/^["']|["']$/g, ""));
  }
  return values;
};

/**
 * The project's route on the local gateway's API server: `/p/<profile>` on the host listener, with
 * the profile's own key. The profile belongs to Prompt Studio, so a missing key is generated here;
 * the host must have the API server enabled (API_SERVER_ENABLED) for the route to answer.
 */
export async function localServer(profile: string, home = hermesHome()) {
  const host = await readEnvFile(join(home, ".env"));
  if (host.get("API_SERVER_ENABLED") !== "true") return undefined;
  const envPath = join(home, "profiles", profile, ".env");
  let key = (await readEnvFile(envPath)).get("API_SERVER_KEY");
  if (!key) {
    key = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
    await appendFile(envPath, `\nAPI_SERVER_KEY=${key}\n`, { mode: 0o600 });
  }
  const address = host.get("API_SERVER_HOST") || "127.0.0.1";
  const port = host.get("API_SERVER_PORT") || "8642";
  return { baseUrl: `http://${address}:${port}/p/${profile}`, apiKey: key };
}

export async function serverHealthy(baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  return fetch(`${origin}/health`, { signal: AbortSignal.timeout(3000) })
    .then((response) => response.ok)
    .catch(() => false);
}
