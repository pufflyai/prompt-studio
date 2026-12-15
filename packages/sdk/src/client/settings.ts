import type { Settings, UpdateSettingsInput } from "../api/settings";
import type { RequestFn, RequestOptions } from "./request";

type SettingsRequestOptions = Pick<RequestOptions, "signal">;

export type SettingsClient = {
  /** The inbox, machine-token and session limit settings retire in API 0.7. */
  get(options?: SettingsRequestOptions): Promise<Settings>;
  /** Only teams_enabled and managed_extensions_enabled remain writable in API 0.7. */
  update(input: UpdateSettingsInput, options?: SettingsRequestOptions): Promise<Settings>;
};

export const createSettingsClient = (request: RequestFn): SettingsClient => ({
  get: (options) => request("/v1/settings", options),
  update: (input, options) => request("/v1/settings", { ...options, method: "PATCH", body: input }),
});
