import { randomBytes } from "node:crypto";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AppBindings } from "../../types";
import type { WorkspacesRouteDeps } from "./deps";
import { workspaceMediaResponse } from "./endpoints/workspace-media";

// Native video requests cannot set Authorization. Only an authenticated caller can mint
// a random, single-file grant. No workspace or path from the playback request is trusted.
export const createMediaGrants = (now = Date.now) => {
  const grants = new Map<string, { id: string; path: string; expires: number }>();
  return {
    registerPlayback(app: OpenAPIHono<AppBindings>, deps: WorkspacesRouteDeps) {
      app.get("/v1/workspace-media", async (c) => {
        const key = c.req.query("grant") ?? "";
        const value = grants.get(key);
        if (!value || value.expires <= now()) {
          grants.delete(key);
          return c.body(null, 401);
        }
        return workspaceMediaResponse(deps, value.id, value.path, c.req.raw);
      });
    },
    registerIssuer(app: OpenAPIHono<AppBindings>) {
      app.post("/v1/workspaces/:id/media", (c) => {
        const path = c.req.query("path");
        if (!path || !/\.mp4$/i.test(path)) return c.body(null, 400);
        const grant = randomBytes(32).toString("base64url");
        for (const [key, value] of grants) if (value.expires <= now()) grants.delete(key);
        if (grants.size >= 256) grants.delete(grants.keys().next().value!);
        grants.set(grant, { id: c.req.param("id"), path, expires: now() + 2 * 60 * 60 * 1000 });
        c.header("Cache-Control", "no-store");
        return c.json({ grant });
      });
    },
  };
};
