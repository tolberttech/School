import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt, isNull, lt, ne, or } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { COUNTIES, normalizePhone } from "@shared/domain";
import type { DB } from "./db";
import { clientIp, HttpError, isUniqueViolation, parse, required, type School, type User } from "./http";
import { signupMode, tidy, validInvite } from "./invites";
import { invites, schools, sessions, users, years } from "./schema";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const COOKIE = "rb_session";
const SESSION_DAYS = 14;

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scryptAsync(pw, salt, 64)).toString("hex")}`;
}
async function verifyPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":") as [string, string];
  return timingSafeEqual(await scryptAsync(pw, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}
const DUMMY = hashPassword("not a real password");

/** Easy to read aloud and copy by hand: no 0/O or 1/l. */
export function temporaryPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const part = () => Array.from({ length: 4 }, () => abc[randomInt(abc.length)]).join("");
  return `${part()}-${part()}-${part()}`;
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const password = z.string().min(8, "Use at least 8 characters.").max(200);

/** People sign in with an email or a phone number; many staff only have a phone. */
export function parseContact(raw: string): { email: string | null; phone: string | null } {
  const v = raw.trim().toLowerCase();
  if (v.includes("@")) {
    if (!z.email().safeParse(v).success) throw new HttpError(400, "That email address does not look right.");
    return { email: v, phone: null };
  }
  const phone = normalizePhone(v);
  if (!phone) throw new HttpError(400, "Enter an email address or a phone number, like 0770 123 456.");
  return { email: null, phone };
}

export function authRoutes(app: FastifyInstance, db: DB) {
  async function startSession(reply: FastifyReply, userId: string) {
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
    await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt });
    await db.update(users).set({ lastSignIn: new Date() }).where(eq(users.id, userId));
    reply.setCookie(COOKIE, token, {
      path: "/", httpOnly: true, sameSite: "lax",
      secure: process.env.NODE_ENV === "production", expires: expiresAt,
    });
  }

  async function describe(user: User, school: School) {
    const [year] = await db.select().from(years)
      .where(and(eq(years.schoolId, school.id), eq(years.isCurrent, true)));
    const { passwordHash: _, lastSignIn: _l, ...safe } = user;
    const { nextReceiptNo: _r, nextStudentNo: _s, ...rest } = school;
    return { user: safe, school: rest, year: year ?? null };
  }

  const perAccount = {
    rateLimit: {
      max: 10, timeWindow: "15 minutes", hook: "preHandler" as const,
      // A whole school often shares one address, so count per person as well as per address.
      keyGenerator: (r: FastifyRequest) =>
        `${clientIp(r)}|${String((r.body as any)?.identifier ?? r.user?.id ?? "").trim().toLowerCase()}`,
    },
  };

  app.get("/api/auth/signup", { config: { public: true } as any }, () => ({ mode: signupMode() }));

  app.post("/api/auth/signup", { config: { public: true, rateLimit: { max: 20, timeWindow: "1 hour" } } as any }, async (req, reply) => {
    const b = parse(z.object({
      schoolName: required(120), county: z.enum(COUNTIES), name: required(100),
      identifier: required(120), password, inviteCode: z.string().max(80).default(""),
    }), req.body);
    const mode = signupMode();
    if (mode === "closed") throw new HttpError(403, "New schools cannot sign up at the moment.");
    const contact = parseContact(b.identifier);
    const passwordHash = await hashPassword(b.password);
    try {
      const out = await db.transaction(async (tx) => {
        const [school] = await tx.insert(schools).values({
          name: b.schoolName, county: b.county, email: contact.email ?? "", phone: contact.phone ?? "",
        }).returning();
        if (mode === "invite" && !validInvite(b.inviteCode)) {
          // Claimed and checked in one step, so two schools cannot share a code.
          const claimed = await tx.update(invites).set({ usedAt: new Date(), schoolId: school!.id })
            .where(and(eq(invites.code, tidy(b.inviteCode)), isNull(invites.usedAt))).returning({ id: invites.id });
          if (!claimed.length)
            throw new HttpError(403, "That invite code is not valid, or a school has already used it. Check it with the person who gave it to you.");
        }
        const [user] = await tx.insert(users).values({
          schoolId: school!.id, name: b.name, ...contact, passwordHash, role: "admin",
        }).returning();
        return { school: school!, user: user! };
      });
      await startSession(reply, out.user.id);
      return describe(out.user, out.school);
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, "An account already uses that email or phone. Sign in instead.");
      throw e;
    }
  });

  app.post("/api/auth/login", { config: { public: true, ...perAccount } as any }, async (req, reply) => {
    const b = parse(z.object({ identifier: required(120), password: z.string().min(1).max(200) }), req.body);
    const c = parseContact(b.identifier);
    const [user] = await db.select().from(users)
      .where(c.email ? eq(users.email, c.email) : eq(users.phone, c.phone!));
    const ok = await verifyPassword(b.password, user?.passwordHash ?? (await DUMMY));
    if (!user || !ok || !user.active)
      throw new HttpError(401, "That sign-in and password do not match. Check both and try again.");
    const [school] = await db.select().from(schools).where(eq(schools.id, user.schoolId));
    await startSession(reply, user.id);
    return describe(user, school!);
  });

  app.post("/api/auth/logout", { config: { public: true } as any }, async (req, reply) => {
    const t = req.cookies[COOKIE];
    if (t) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(t)));
    reply.clearCookie(COOKIE, { path: "/" });
    return { ok: true };
  });

  app.addHook("preValidation", async (req) => {
    const cfg = req.routeOptions.config as { public?: boolean };
    if (!req.url.startsWith("/api/") || cfg.public) return;
    const t = req.cookies[COOKIE];
    const [row] = t
      ? await db.select({ user: users, school: schools }).from(sessions)
          .innerJoin(users, eq(users.id, sessions.userId))
          .innerJoin(schools, eq(schools.id, users.schoolId))
          .where(and(eq(sessions.tokenHash, hashToken(t)), gt(sessions.expiresAt, new Date()), eq(users.active, true)))
      : [];
    if (!row) throw new HttpError(401, "Please sign in.");
    req.user = row.user;
    req.school = row.school;
    if (row.user.mustChangePassword && !["/api/me", "/api/auth/password"].includes(req.routeOptions.url ?? ""))
      throw new HttpError(403, "Choose your own password first.");
  });

  app.get("/api/me", (req) => describe(req.user, req.school));

  app.post("/api/auth/password", { config: perAccount as any }, async (req) => {
    const b = parse(z.object({ current: z.string().max(200), next: password }), req.body);
    if (!(await verifyPassword(b.current, req.user.passwordHash)))
      throw new HttpError(400, "Your current password is not right.");
    if (b.current === b.next) throw new HttpError(400, "Choose a password you have not used here before.");
    await db.update(users).set({ passwordHash: await hashPassword(b.next), mustChangePassword: false })
      .where(eq(users.id, req.user.id));
    // Sign out every other device.
    await db.delete(sessions).where(and(
      eq(sessions.userId, req.user.id),
      ne(sessions.tokenHash, hashToken(req.cookies[COOKIE]!)),
    ));
    return { ok: true };
  });
}

export async function resetPassword(db: DB, identifier: string) {
  const c = parseContact(identifier);
  const [user] = await db.select().from(users)
    .where(or(c.email ? eq(users.email, c.email) : undefined, c.phone ? eq(users.phone, c.phone) : undefined));
  if (!user) throw new Error(`No account uses ${identifier}.`);
  const temp = temporaryPassword();
  await db.update(users).set({ passwordHash: await hashPassword(temp), mustChangePassword: true }).where(eq(users.id, user.id));
  await db.delete(sessions).where(eq(sessions.userId, user.id));
  return temp;
}
