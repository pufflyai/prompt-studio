import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import dashboard from "../../packages/pst-dashboard/vite.config";
import { addTour, addTracker, tourPath, webviewRuntime } from "./tour-html";

const script = readFileSync("/tmp/psdev-tour.js");
const frame = readFileSync("/tmp/psdev-frame.js", "utf8");
type Middleware = (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => void;

export default {
  ...dashboard,
  plugins: [
    ...dashboard.plugins!,
    {
      name: "psdev-preview-tour",
      transformIndexHtml: addTour,
      configureServer(server: { middlewares: { use: (handler: Middleware) => void } }) {
        server.middlewares.use(async (req, res, next) => {
          if (req.method !== "GET" || !req.url) return next();
          if (req.url === tourPath) {
            res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
            res.setHeader("Content-Type", "text/javascript");
            return res.end(script);
          }
          // Only intercept the sandbox bootstrap. The API still verifies each webview grant.
          const url = new URL(req.url, "http://localhost");
          if (!webviewRuntime.test(url.pathname)) return next();
          try {
            const upstream = await fetch(new URL(url.pathname + url.search, process.env.PSTDIO_API_URL), {
              redirect: "error",
              headers: req.headers.origin ? { origin: req.headers.origin } : undefined,
            });
            if (!upstream.ok) return next();
            for (const header of [
              "content-type",
              "cache-control",
              "referrer-policy",
              "access-control-allow-origin",
              "vary",
            ]) {
              const value = upstream.headers.get(header);
              if (value) res.setHeader(header, value);
            }
            res.end(addTracker(await upstream.text(), frame));
          } catch (error) {
            next(error);
          }
        });
      },
    },
  ],
};
