import { createHmac, timingSafeEqual } from "node:crypto";
import { type DesktopSignal, desktopLabel, desktopProofInput } from "pstdio-api-contracts";

export interface AlertRuntime {
  origin: string;
  token: string;
}

const readLabel = async (runtime: AlertRuntime, path: string, id: string, projectId?: string) => {
  const response = await fetch(`${runtime.origin}/v1/${path}/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${runtime.token}` },
    redirect: "error",
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) return;
  const row = (await response.json()) as Record<string, unknown>;
  if (row.id !== id || row.archived || (projectId && row.project_id !== projectId)) return;
  const label = projectId ? row.title : row.name;
  if (typeof label === "string") return desktopLabel(label);
};

// The renderer reports visibility, but only the local runtime can attest the event.
// Never pass the authentication proof on to the native click handler.
export const authenticatedSignal = async (event: DesktopSignal, runtime: AlertRuntime) => {
  const { proof, ...signal } = event;
  if (!proof || Math.abs(Date.now() - proof.issuedAt) > 15000) return;
  const expected = createHmac("sha256", runtime.token).update(desktopProofInput(signal, proof.issuedAt)).digest();
  const actual = Buffer.from(proof.mac, "hex");
  if (actual.length !== expected.length || !timingSafeEqual(expected, actual)) return;
  if (signal.kind === "extension" || !signal.names) return signal;
  const [session, project] = await Promise.all([
    readLabel(runtime, "sessions", signal.sessionId, signal.projectId),
    readLabel(runtime, "projects", signal.projectId),
  ]).catch(() => []);
  if (session !== signal.names.session || project !== signal.names.project) delete signal.names;
  return signal;
};
