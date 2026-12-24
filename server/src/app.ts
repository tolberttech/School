import { existsSync } from "node:fs";
import path from "node:path";
import compress from "@fastify/compress";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { academicRoutes } from "./academics";
import { authRoutes } from "./auth";
import { ROOT, type DB } from "./db";
import { feeRoutes } from "./fees";
import { clientIp, HttpError } from "./http";
import { ownerRoutes } from "./owner";
import { schoolRoutes } from "./school";
import { studentRoutes } from "./students";

export async function buildApp(db: DB, opts: { logger?: boolean } = {}) {
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 2 * 1024 * 1024,
    // Trust only the proxy directly in front of us; anything further back can be forged.
    trustProxy: process.env.TRUST_PROXY === "1" ? (_addr: string, hop: number) => hop < 1 : false,
  });
  const allowedOrigin = process.env.APP_ORIGIN;

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"], connectSrc: ["'self'"], frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
  });
  await app.register(compress);
  await app.register(cookie);
  await app.register(rateLimit, { max: 1200, timeWindow: "1 minute", keyGenerator: clientIp });

  app.setErrorHandler((err: any, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    const message = err instanceof HttpError ? err.message
      : status === 429 ? "Too many attempts. Wait a few minutes and try again."
      : status < 500 ? err.message
      : "Something went wrong on our side. Nothing was saved. Try again.";
    reply.status(status).send({ error: message });
  });

  // Cookies are SameSite=Lax; this also refuses writes sent from another site's page.
  app.addHook("onRequest", async (req) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
    const origin = req.headers.origin;
    if (!origin || origin === allowedOrigin) return;
    let host = "";
    try { host = new URL(origin).host; } catch { /* refused below */ }
    if (host !== req.headers.host) throw new HttpError(403, "This request came from another site.");
  });
  app.addHook("onSend", async (req, reply) => {
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "no-store");
  });

  app.get("/api/health", { config: { public: true } as any }, () => ({ ok: true }));
  authRoutes(app, db);
  schoolRoutes(app, db);
  studentRoutes(app, db);
  academicRoutes(app, db);
  feeRoutes(app, db);
  ownerRoutes(app, db);

  const web = path.join(ROOT, "dist/web");
  if (existsSync(web)) {
    await app.register(fastifyStatic, {
      root: web,
      setHeaders: (res, file) => {
        res.header("Cache-Control", file.includes(`${path.sep}assets${path.sep}`)
          ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
  }
  app.setNotFoundHandler((req, reply) => {
    if (existsSync(web) && req.method === "GET" && !req.url.startsWith("/api/") && !path.extname(req.url.split("?")[0]!))
      return reply.sendFile("index.html");
    return reply.status(404).send({ error: "Not found." });
  });
  return app;
}
