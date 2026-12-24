import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Role } from "@shared/domain";
import type { years, schools, users } from "./schema";

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}
export const notFound = (what: string) => new HttpError(404, `${what} was not found.`);
export const forbidden = () => new HttpError(403, "Your role does not allow this.");

export type User = typeof users.$inferSelect;
export type School = typeof schools.$inferSelect;
export type Year = typeof years.$inferSelect;

declare module "fastify" {
  interface FastifyRequest {
    user: User;
    school: School;
  }
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data ?? {});
  if (r.success) return r.data;
  const first = r.error.issues[0]!;
  const field = first.path.length ? `${first.path.join(".")}: ` : "";
  throw new HttpError(400, `${field}${first.message}`);
}

export const allow = (...roles: Role[]) => async (req: FastifyRequest, _reply: FastifyReply) => {
  if (!roles.includes(req.user.role)) throw forbidden();
};

/** The visitor's address. Name a header only if the host overwrites whatever a visitor sends in it. */
export function clientIp(req: FastifyRequest): string {
  const v = process.env.CLIENT_IP_HEADER && req.headers[process.env.CLIENT_IP_HEADER.toLowerCase()];
  return typeof v === "string" && v ? v : req.ip;
}

/** Liberia keeps GMT all year, so the UTC date is the local date. */
export const today = () => new Date().toISOString().slice(0, 10);

export const uuid = z.uuid("is not a valid id");
export const idParam = z.object({ id: uuid });
export const isoDate = z.iso.date("must be a date");
export const text = (max: number) => z.string().trim().max(max);
export const required = (max: number) => text(max).min(1, "is required");

/** Postgres unique violation, whichever driver raised it. */
export function isUniqueViolation(e: unknown): boolean {
  for (let x = e as any; x; x = x.cause) if (x.code === "23505") return true;
  return false;
}
