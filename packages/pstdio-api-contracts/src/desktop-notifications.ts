import { z } from "zod";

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
const base = { id, projectId: id };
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
  save: (settings: NotificationSettings) => Promise<void>;
  test: () => Promise<void>;
  submit: (signal: DesktopSignal, visible: boolean) => Promise<void>;
  onOpen: (listener: (signal: DesktopSignal, token: string) => void) => () => void;
  activate: (token: string) => Promise<boolean>;
  onChange: (listener: () => void) => () => void;
}
