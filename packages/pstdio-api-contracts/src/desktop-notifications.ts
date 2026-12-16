import { z } from "zod";
import { createResultHash } from "./result-hash";

export const desktopSignalTable = "desktop_signals";
const id = z.string().min(1).max(512);
const text = (length: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(length)
    .refine((value) => !/[\p{Cc}\p{Bidi_Control}]/u.test(value));
export const desktopMessageSchema = z.strictObject({
  title: text(100),
  body: text(240).optional(),
  target: z.strictObject({ type: text(128), id }),
  dedupeKey: text(200),
});
const proof = z.strictObject({ issuedAt: z.number().int(), mac: z.string().regex(/^[a-f0-9]{64}$/) });
const base = { id, projectId: id, proof: proof.optional() };
const names = z.strictObject({ session: text(90), project: text(90) }).optional();
const agent = z.enum(["Claude", "Codex"]).optional();
export const desktopSignalSchema = z.union([
  z.strictObject({
    ...base,
    agent,
    names,
    sessionId: id,
    kind: z.enum(["approval", "question"]),
    phase: z.enum(["start", "confirm"]),
  }),
  z.strictObject({ ...base, agent, names, sessionId: id, kind: z.enum(["success", "failure"]) }),
  desktopMessageSchema.extend({ ...base, kind: z.literal("extension"), extensionId: text(200), sourceId: id }),
]);
export type DesktopSignal = z.infer<typeof desktopSignalSchema>;
// Both ends parse with the same strict schema before signing. Optional user labels
// are verified separately against live host data and never travel on the event.
export const desktopProofInput = (event: DesktopSignal, issuedAt: number) => {
  const { proof: _, ...signal } = desktopSignalSchema.parse(event);
  if ("names" in signal) delete signal.names;
  return JSON.stringify(["pstdio.desktop.v1", issuedAt, signal]);
};
export const desktopLabelStorage = "pstdio.desktop-labels";
export const desktopLabelDigest = (type: "session" | "project", id: string, value: string) =>
  createResultHash().digest(JSON.stringify([type, id, value]));
export const desktopLabel = (label: string) => {
  const chars = Array.from(label);
  return chars.length <= 42 ? label : [...chars.slice(0, 22), "…", ...chars.slice(-17)].join("");
};

export const notificationSettingsSchema = z.strictObject({
  mode: z.enum(["away", "background", "always", "never"]),
  question: z.boolean(),
  approval: z.boolean(),
  success: z.boolean(),
  failure: z.boolean(),
  sound: z.boolean(),
  extensions: z.array(id).max(512),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;
export const initialNotificationSettings = (): NotificationSettings => ({
  mode: "away",
  question: true,
  approval: true,
  success: true,
  failure: true,
  sound: false,
  extensions: [],
});
export interface NotificationAccess {
  settings: NotificationSettings | null;
  supported: boolean;
  blocked: boolean;
}
export interface DesktopNotificationBridge {
  read: () => Promise<NotificationAccess>;
  save: (settings: NotificationSettings, previous?: NotificationSettings | null) => Promise<void>;
  test: () => Promise<void>;
  submit: (signal: DesktopSignal, visible: () => boolean | undefined) => Promise<void>;
  onUnavailable?: (listener: () => void) => () => void;
  onOpen: (listener: (signal: DesktopSignal, token: string) => void) => () => void;
  activate: (token: string) => Promise<boolean>;
  onChange: (listener: () => void) => () => void;
}
