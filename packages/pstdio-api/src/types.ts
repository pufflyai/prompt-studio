import type { RouteConfig, RouteHandler } from "@hono/zod-openapi";

export type AppBindings = {
  Variables: {
    requestId?: string;
    invocationHuman?: boolean;
  };
};

export type AppRouteHandler<R extends RouteConfig> = RouteHandler<R, AppBindings>;
