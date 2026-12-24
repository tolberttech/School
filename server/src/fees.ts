import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { convert, CURRENCIES, LAST_LEVEL, PAYMENT_METHODS } from "@shared/domain";
import { query, type DB } from "./db";
import { allow, HttpError, idParam, isoDate, isUniqueViolation, notFound, parse, required, text, today, uuid } from "./http";
import { currentYear, getEnrollment } from "./lookup";
import { feeItems, payments, schools, enrollments } from "./schema";

const level = z.number().int().min(1).max(LAST_LEVEL);
const amount = z.number().int().positive("must be more than zero").max(1e12);

type Balance = {
  enrollmentId: string; studentId: string; studentNo: string; name: string; guardianName: string; guardianPhone: string;
  classId: string; level: number; section: string; billed: string; discount: string; paid: string;
};

export function feeRoutes(app: FastifyInstance, db: DB) {
  const office = { preHandler: allow("admin", "bursar") };

  app.get("/api/fees/items", office, async (req) => {
    const year = await currentYear(db, req.school.id);
    return db.select().from(feeItems).where(eq(feeItems.yearId, year.id)).orderBy(asc(feeItems.fromLevel), asc(feeItems.name));
  });

  const itemFields = z.object({ name: required(60), amount, fromLevel: level, toLevel: level })
    .refine((f) => f.fromLevel <= f.toLevel, "The first grade comes after the last grade.");

  app.post("/api/fees/items", office, async (req) => {
    const b = parse(itemFields, req.body);
    const year = await currentYear(db, req.school.id);
    const [f] = await db.insert(feeItems).values({ schoolId: req.school.id, yearId: year.id, ...b }).returning();
    return f;
  });
  app.put("/api/fees/items/:id", office, async (req) => {
    const { id } = parse(idParam, req.params);
    const done = await db.update(feeItems).set(parse(itemFields, req.body))
      .where(and(eq(feeItems.id, id), eq(feeItems.schoolId, req.school.id))).returning({ id: feeItems.id });
    if (!done.length) throw notFound("That fee");
    return { ok: true };
  });
  app.delete("/api/fees/items/:id", office, async (req) => {
    const { id } = parse(idParam, req.params);
    const done = await db.delete(feeItems)
      .where(and(eq(feeItems.id, id), eq(feeItems.schoolId, req.school.id))).returning({ id: feeItems.id });
    if (!done.length) throw notFound("That fee");
    return { ok: true };
  });

  /** Withdrawn students stay listed while they owe or have paid. */
  app.get("/api/fees/balances", office, async (req) => {
    const year = await currentYear(db, req.school.id);
    const rows = await query<Balance>(db, sql`
      select e.id as "enrollmentId", s.id as "studentId", s.student_no as "studentNo",
        s.first_name || ' ' || s.last_name as name, s.guardian_name as "guardianName", s.guardian_phone as "guardianPhone",
        c.id as "classId", c.level, c.section, e.discount,
        coalesce((select sum(f.amount) from fee_items f where f.year_id = e.year_id
          and c.level between f.from_level and f.to_level), 0) billed,
        coalesce((select sum(p.credited) from payments p where p.enrollment_id = e.id and p.voided_at is null), 0) paid
      from enrollments e join students s on s.id = e.student_id join classes c on c.id = e.class_id
      where e.year_id = ${year.id} order by c.level, c.section, s.last_name, s.first_name`);
    return rows.map((r) => {
      const [billed, discount, paid] = [Number(r.billed), Number(r.discount), Number(r.paid)];
      return { ...r, billed, discount, paid, balance: billed - discount - paid };
    });
  });

  /** One student's account: what was charged, what came in. */
  app.get("/api/fees/account/:id", office, async (req) => {
    const { id } = parse(idParam, req.params);
    const e = await getEnrollment(db, req.school.id, id);
    const [items, paid] = await Promise.all([
      query<{ id: string; name: string; amount: string }>(db, sql`select f.id, f.name, f.amount from fee_items f
        join classes c on c.id = ${e.classId} where f.year_id = ${e.yearId}
        and c.level between f.from_level and f.to_level order by f.name`),
      db.select().from(payments).where(eq(payments.enrollmentId, id)).orderBy(sql`${payments.receiptNo} desc`),
    ]);
    const charges = items.map((i) => ({ ...i, amount: Number(i.amount) }));
    const billed = charges.reduce((a, i) => a + i.amount, 0);
    const credited = paid.filter((p) => !p.voidedAt).reduce((a, p) => a + p.credited, 0);
    return {
      charges, payments: paid, discount: e.discount, discountNote: e.discountNote,
      billed, paid: credited, balance: billed - e.discount - credited,
    };
  });

  app.patch("/api/enrollments/:id/discount", office, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ discount: z.number().int().min(0).max(1e12), discountNote: text(120) }), req.body);
    if (b.discount && !b.discountNote) throw new HttpError(400, "Say what the discount is for.");
    await getEnrollment(db, req.school.id, id);
    await db.update(enrollments).set(b).where(eq(enrollments.id, id));
    return { ok: true };
  });

  app.post("/api/payments", office, async (req) => {
    const b = parse(z.object({
      enrollmentId: uuid, amount, currency: z.enum(CURRENCIES), rate: z.number().int().min(100).max(10_000_000),
      method: z.enum(PAYMENT_METHODS), reference: text(80), paidOn: isoDate, clientKey: uuid,
    }), req.body);
    if (b.paidOn > today()) throw new HttpError(400, "The payment date is in the future.");
    if (b.method !== "cash" && !b.reference) throw new HttpError(400, "Enter the transaction or deposit slip number.");
    const credited = convert(b.amount, b.currency, req.school.currency, b.rate);
    if (credited < 1) throw new HttpError(400, "That amount is too small to credit.");
    const schoolId = req.school.id;
    await getEnrollment(db, schoolId, b.enrollmentId);
    const already = async () => (await db.select().from(payments)
      .where(and(eq(payments.schoolId, schoolId), eq(payments.clientKey, b.clientKey))))[0];
    const before = await already();
    if (before) return before;
    try {
      return await db.transaction(async (tx) => {
        const [n] = await tx.update(schools).set({ nextReceiptNo: sql`${schools.nextReceiptNo} + 1` })
          .where(eq(schools.id, schoolId)).returning({ next: schools.nextReceiptNo });
        const [p] = await tx.insert(payments)
          .values({ schoolId, ...b, credited, receiptNo: n!.next - 1, receivedBy: req.user.id }).returning();
        return p!;
      });
    } catch (e) {
      const twin = isUniqueViolation(e) ? await already() : undefined;
      if (twin) return twin;
      throw e;
    }
  });

  app.get("/api/payments", office, async (req) => {
    const p = parse(z.object({ from: isoDate, to: isoDate }), req.query);
    const rows = await query<any>(db, sql`
      select p.id, p.receipt_no as "receiptNo", p.amount, p.currency, p.credited, p.method, p.reference,
        p.paid_on::text as "paidOn", (p.voided_at is not null) as voided, u.name as "receivedBy",
        s.first_name || ' ' || s.last_name as name, s.id as "studentId"
      from payments p join enrollments e on e.id = p.enrollment_id join students s on s.id = e.student_id
      left join users u on u.id = p.received_by
      where p.school_id = ${req.school.id} and p.paid_on between ${p.from} and ${p.to}
      order by p.receipt_no desc`);
    return rows.map((r) => ({ ...r, amount: Number(r.amount), credited: Number(r.credited) }));
  });

  app.get("/api/payments/:id", office, async (req) => {
    const { id } = parse(idParam, req.params);
    const [r] = await query<any>(db, sql`
      select p.id, p.receipt_no as "receiptNo", p.amount, p.currency, p.rate, p.credited, p.method, p.reference,
        p.paid_on::text as "paidOn", (p.voided_at is not null) as voided, p.void_reason as "voidReason", u.name as "receivedBy",
        s.first_name || ' ' || s.last_name as name, s.id as "studentId", s.student_no as "studentNo",
        c.level, c.section, y.name as year,
        coalesce((select sum(f.amount) from fee_items f where f.year_id = e.year_id and c.level between f.from_level and f.to_level), 0)
          - e.discount - coalesce((select sum(x.credited) from payments x where x.enrollment_id = e.id and x.voided_at is null
            and x.receipt_no <= p.receipt_no), 0) as "balanceAfter"
      from payments p join enrollments e on e.id = p.enrollment_id join students s on s.id = e.student_id
      join classes c on c.id = e.class_id join academic_years y on y.id = e.year_id left join users u on u.id = p.received_by
      where p.id = ${id} and p.school_id = ${req.school.id}`);
    if (!r) throw notFound("That receipt");
    return { ...r, amount: Number(r.amount), credited: Number(r.credited), balanceAfter: Number(r.balanceAfter) };
  });

  app.post("/api/payments/:id/void", { preHandler: allow("admin") }, async (req) => {
    const { id } = parse(idParam, req.params);
    const { reason } = parse(z.object({ reason: required(200) }), req.body);
    const done = await db.update(payments).set({ voidedAt: new Date(), voidReason: reason, voidedBy: req.user.id })
      .where(and(eq(payments.id, id), eq(payments.schoolId, req.school.id), isNull(payments.voidedAt))).returning({ id: payments.id });
    if (!done.length) throw notFound("An active receipt with that number");
    return { ok: true };
  });
}
