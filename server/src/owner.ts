import { and, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { hashPassword, temporaryPassword } from "./auth";
import { query, type DB } from "./db";
import { clientIp, HttpError, idParam, notFound, parse, required } from "./http";
import { ownerEnabled, ownerSession, ownerSignIn, tidy } from "./invites";
import { invites, sessions, users } from "./schema";

const COOKIE = "rb_owner";
const HOURS = 12;
const cookie = { path: "/api/owner", httpOnly: true, sameSite: "strict" as const };
const pretty = (code: string) => code.match(/.{1,4}/g)!.join("-");

/** The person who runs the service. Sees schools and totals, never a student's record. */
export function ownerRoutes(app: FastifyInstance, db: DB) {
  // "public" only means no school account is needed: `only` guards everything but signing in and out.
  const only = {
    config: { public: true } as any,
    preHandler: async (req: FastifyRequest) => {
      if (!ownerSession(req.cookies[COOKIE])) throw new HttpError(401, "Please sign in.");
    },
  };

  app.post("/api/owner/login", {
    config: { public: true, rateLimit: { max: 10, timeWindow: "15 minutes", keyGenerator: (r: FastifyRequest) => `owner|${clientIp(r)}` } } as any,
  }, async (req, reply) => {
    if (!ownerEnabled()) throw new HttpError(404, "The owner's page is not switched on. Set OWNER_PASSWORD, at least 12 characters, on the server.");
    const token = ownerSignIn(parse(z.object({ password: z.string().max(200) }), req.body).password, HOURS);
    if (!token) throw new HttpError(401, "That password is not right.");
    reply.setCookie(COOKIE, token, { ...cookie, secure: process.env.NODE_ENV === "production", maxAge: HOURS * 3600 });
    return { ok: true };
  });

  app.post("/api/owner/logout", { config: { public: true } as any }, async (_req, reply) => {
    reply.clearCookie(COOKIE, cookie);
    return { ok: true };
  });

  app.get("/api/owner", only, async () => {
    const [schools, waiting] = await Promise.all([
      query<any>(db, sql`
        select s.id, s.name, s.county, s.city, s.created_at::text as "joined", (s.onboarded_at is not null) as ready,
          (select count(*) from students x where x.school_id = s.id and x.status = 'active')::int students,
          (select count(*) from users u where u.school_id = s.id and u.active)::int staff,
          (select max(u.last_sign_in)::text from users u where u.school_id = s.id) as "lastSignIn",
          (select coalesce(json_agg(json_build_object('id', u.id, 'name', u.name, 'contact', coalesce(u.phone, u.email)) order by u.created_at), '[]'::json)
            from users u where u.school_id = s.id and u.role = 'admin' and u.active) as admins,
          (select i.note from invites i where i.school_id = s.id limit 1) as invite
        from schools s
        order by s.created_at desc`),
      db.select({ id: invites.id, code: invites.code, note: invites.note, createdAt: invites.createdAt })
        .from(invites).where(isNull(invites.usedAt)).orderBy(sql`${invites.createdAt} desc`),
    ]);
    return { schools, invites: waiting.map((i) => ({ ...i, code: pretty(i.code) })) };
  });

  app.post("/api/owner/invites", only, async (req) => {
    const { note } = parse(z.object({ note: required(100) }), req.body);
    const [i] = await db.insert(invites).values({ note, code: tidy(temporaryPassword()) }).returning();
    return { id: i!.id, note, code: pretty(i!.code) };
  });

  /** Administrators only: they reset the passwords of everyone else in their school. */
  app.post("/api/owner/admins/:id/reset-password", only, async (req) => {
    const { id } = parse(idParam, req.params);
    const temp = temporaryPassword();
    const passwordHash = await hashPassword(temp);
    const done = await db.transaction(async (tx) => {
      const [u] = await tx.update(users).set({ passwordHash, mustChangePassword: true })
        .where(and(eq(users.id, id), eq(users.role, "admin"), eq(users.active, true))).returning({ id: users.id, schoolId: users.schoolId });
      if (u) await tx.delete(sessions).where(eq(sessions.userId, u.id));
      return u;
    });
    if (!done) throw notFound("That administrator");
    req.log.info({ userId: done.id, schoolId: done.schoolId }, "owner reset an administrator password");
    return { temporaryPassword: temp };
  });

  app.delete("/api/owner/invites/:id", only, async (req) => {
    const { id } = parse(idParam, req.params);
    const gone = await db.delete(invites).where(and(eq(invites.id, id), isNull(invites.usedAt))).returning({ id: invites.id });
    if (gone.length) return { ok: true };
    const [used] = await db.select({ id: invites.id }).from(invites).where(eq(invites.id, id));
    throw used ? new HttpError(409, "A school has already used that code.") : notFound("That code");
  });
}
