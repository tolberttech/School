import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { COUNTIES, CURRENCIES, LAST_LEVEL, ROLES, TERMS } from "@shared/domain";
import { hashPassword, parseContact, temporaryPassword } from "./auth";
import { query, type DB } from "./db";
import { allow, HttpError, idParam, isoDate, isUniqueViolation, notFound, parse, required, text, today, uuid } from "./http";
import { currentYear } from "./lookup";
import { classes, classSubjects, feeItems, payments, schools, sessions, subjects, users, years } from "./schema";

const level = z.number().int().min(1).max(LAST_LEVEL);
const yearFields = z.object({ name: required(20), startsOn: isoDate, endsOn: isoDate });
const datesInOrder = (y: { startsOn: string; endsOn: string }) => {
  if (y.endsOn <= y.startsOn) throw new HttpError(400, "The year must end after it starts.");
};
const profile = z.object({
  name: required(120), county: z.enum(COUNTIES), city: text(80), phone: text(40), email: text(120),
  motto: text(160), principal: text(100),
});
const rules = z.object({
  passMark: z.number().int().min(1).max(100),
  examWeight: z.number().int().min(0).max(100),
  currency: z.enum(CURRENCIES),
  rate: z.number().int().min(100, "must be at least 1").max(10_000_000),
});

export function schoolRoutes(app: FastifyInstance, db: DB) {
  app.patch("/api/school", { preHandler: allow("admin") }, async (req) => {
    const b = parse(profile.extend(rules.shape).partial(), req.body);
    if (b.currency && b.currency !== req.school.currency) {
      const [[f], [p]] = await Promise.all([
        db.select({ id: feeItems.id }).from(feeItems).where(eq(feeItems.schoolId, req.school.id)).limit(1),
        db.select({ id: payments.id }).from(payments).where(eq(payments.schoolId, req.school.id)).limit(1),
      ]);
      if (f || p) throw new HttpError(409, "Fees are already set in the current billing currency, so it can no longer change.");
    }
    if (Object.keys(b).length) await db.update(schools).set(b).where(eq(schools.id, req.school.id));
    return { ok: true };
  });

  /** The setup wizard sends everything at once, so a dropped connection never leaves a half-built school. */
  app.post("/api/setup", { preHandler: allow("admin") }, async (req) => {
    const b = parse(z.object({
      school: profile.extend(rules.shape),
      year: yearFields,
      classes: z.array(z.object({ level, section: text(20), subjects: z.array(required(60)).max(30) })).min(1, "add at least one class").max(120),
      fees: z.array(z.object({ name: required(60), amount: z.number().int().positive(), fromLevel: level, toLevel: level })).max(60),
    }), req.body);
    datesInOrder(b.year);
    if (b.fees.some((f) => f.fromLevel > f.toLevel)) throw new HttpError(400, "A fee's first grade comes after its last grade.");
    const schoolId = req.school.id;
    await db.transaction(async (tx) => {
      const claimed = await tx.update(schools).set({ ...b.school, onboardedAt: new Date() })
        .where(and(eq(schools.id, schoolId), sql`${schools.onboardedAt} is null`)).returning({ id: schools.id });
      if (!claimed.length) throw new HttpError(409, "This school is already set up.");
      const [year] = await tx.insert(years).values({ schoolId, ...b.year }).returning();
      const names = [...new Set(b.classes.flatMap((c) => c.subjects))];
      const subs = names.length
        ? await tx.insert(subjects).values(names.map((name) => ({ schoolId, name }))).returning() : [];
      const subId = new Map(subs.map((s) => [s.name, s.id]));
      const made = await tx.insert(classes)
        .values(b.classes.map((c) => ({ schoolId, yearId: year!.id, level: c.level, section: c.section }))).returning();
      const links = made.flatMap((m) => {
        const c = b.classes.find((x) => x.level === m.level && x.section === m.section)!;
        return [...new Set(c.subjects)].map((n) => ({ classId: m.id, subjectId: subId.get(n)! }));
      });
      if (links.length) await tx.insert(classSubjects).values(links);
      if (b.fees.length) await tx.insert(feeItems).values(b.fees.map((f) => ({ schoolId, yearId: year!.id, ...f })));
    }).catch((e) => {
      if (isUniqueViolation(e)) throw new HttpError(400, "Two classes have the same grade and section.");
      throw e;
    });
    return { ok: true };
  });

  // Academic years ----------------------------------------------------------

  app.get("/api/years", (req) =>
    db.select().from(years).where(eq(years.schoolId, req.school.id)).orderBy(sql`${years.startsOn} desc`));

  app.patch("/api/years/:id", { preHandler: allow("admin") }, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(yearFields.extend({ openTerms: z.array(z.enum(TERMS)) }).partial(), req.body);
    const [y] = await db.select().from(years).where(and(eq(years.id, id), eq(years.schoolId, req.school.id)));
    if (!y) throw notFound("That academic year");
    datesInOrder({ ...y, ...b });
    if (Object.keys(b).length) await db.update(years).set(b).where(eq(years.id, id));
    return { ok: true };
  });

  /** Opens the next year with the same classes, subjects, teachers and fees. Students are placed separately. */
  app.post("/api/years", { preHandler: allow("admin") }, async (req) => {
    const b = parse(yearFields, req.body);
    datesInOrder(b);
    const schoolId = req.school.id;
    const old = await currentYear(db, schoolId);
    if (b.startsOn <= old.startsOn) throw new HttpError(400, "The new year must start after the current one.");
    try {
      return await db.transaction(async (tx) => {
        await tx.update(years).set({ isCurrent: false }).where(eq(years.id, old.id));
        const [year] = await tx.insert(years).values({ schoolId, ...b }).returning();
        const oldClasses = await tx.select().from(classes).where(eq(classes.yearId, old.id));
        if (oldClasses.length) {
          const made = await tx.insert(classes)
            .values(oldClasses.map((c) => ({ schoolId, yearId: year!.id, level: c.level, section: c.section, sponsorId: c.sponsorId })))
            .returning();
          const newId = new Map(oldClasses.map((c) =>
            [c.id, made.find((m) => m.level === c.level && m.section === c.section)!.id]));
          const links = await tx.select().from(classSubjects).where(inArray(classSubjects.classId, oldClasses.map((c) => c.id)));
          if (links.length) await tx.insert(classSubjects).values(links.map((l) => ({
            classId: newId.get(l.classId)!, subjectId: l.subjectId, teacherId: l.teacherId,
          })));
        }
        const fees = await tx.select().from(feeItems).where(eq(feeItems.yearId, old.id));
        if (fees.length) await tx.insert(feeItems).values(fees.map(({ id: _, ...f }) => ({ ...f, yearId: year!.id })));
        return year!;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, "There is already a year with that name.");
      throw e;
    }
  });

  // Staff -------------------------------------------------------------------

  const staffColumns = {
    id: users.id, name: users.name, email: users.email, phone: users.phone, role: users.role, active: users.active,
  };
  app.get("/api/staff", { preHandler: allow("admin", "registrar") }, (req) =>
    db.select(staffColumns).from(users).where(eq(users.schoolId, req.school.id)).orderBy(asc(users.name)));

  app.post("/api/staff", { preHandler: allow("admin") }, async (req) => {
    const b = parse(z.object({ name: required(100), identifier: required(120), role: z.enum(ROLES) }), req.body);
    const temp = temporaryPassword();
    try {
      const [u] = await db.insert(users).values({
        schoolId: req.school.id, name: b.name, role: b.role, ...parseContact(b.identifier),
        passwordHash: await hashPassword(temp), mustChangePassword: true,
      }).returning(staffColumns);
      return { user: u, temporaryPassword: temp };
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, "Someone already signs in with that email or phone.");
      throw e;
    }
  });

  async function findStaff(schoolId: string, id: string) {
    const [u] = await db.select().from(users).where(and(eq(users.id, id), eq(users.schoolId, schoolId)));
    if (!u) throw notFound("That staff member");
    return u;
  }

  app.patch("/api/staff/:id", { preHandler: allow("admin") }, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ name: required(100), role: z.enum(ROLES), active: z.boolean() }).partial(), req.body);
    const u = await findStaff(req.school.id, id);
    if (u.id === req.user.id && (b.active === false || (b.role && b.role !== "admin")))
      throw new HttpError(400, "You cannot remove your own administrator access. Ask another administrator.");
    if (Object.keys(b).length) await db.update(users).set(b).where(eq(users.id, id));
    if (b.active === false) await db.delete(sessions).where(eq(sessions.userId, id));
    return { ok: true };
  });

  app.post("/api/staff/:id/reset-password", { preHandler: allow("admin") }, async (req) => {
    const { id } = parse(idParam, req.params);
    const u = await findStaff(req.school.id, id);
    if (u.id === req.user.id) throw new HttpError(400, "Change your own password under Settings.");
    const temp = temporaryPassword();
    await db.update(users).set({ passwordHash: await hashPassword(temp), mustChangePassword: true }).where(eq(users.id, id));
    await db.delete(sessions).where(eq(sessions.userId, id));
    return { temporaryPassword: temp };
  });

  // Dashboard ---------------------------------------------------------------

  app.get("/api/dashboard", async (req) => {
    const schoolId = req.school.id;
    const year = await currentYear(db, schoolId);
    const { role, id: me } = req.user;
    const day = today();
    const mine = role === "teacher"
      ? sql`and (c.sponsor_id = ${me} or exists (select 1 from class_subjects x where x.class_id = c.id and x.teacher_id = ${me}))` : sql``;
    const openTerms = year.openTerms.length ? year.openTerms : null;

    const seesClasses = role !== "bursar";
    const seesMoney = role === "admin" || role === "bursar";

    const [counts, classRows, trend, absent, marking, fees, months, recent] = await Promise.all([
      query<{ sex: "F" | "M"; n: number }>(db, sql`
        select s.sex, count(*)::int n from enrollments e join students s on s.id = e.student_id
        join classes c on c.id = e.class_id
        where e.year_id = ${year.id} and s.status = 'active' ${mine} group by s.sex`),
      seesClasses ? query<{ id: string; level: number; section: string; students: number; marked: number; here: number }>(db, sql`
        select c.id, c.level, c.section, count(s.id)::int students, count(a.id)::int marked,
          (count(*) filter (where a.status in ('present','late')))::int here
        from classes c left join enrollments e on e.class_id = c.id
        left join students s on s.id = e.student_id and s.status = 'active'
        left join attendance a on a.enrollment_id = e.id and a.date = ${day} and s.id is not null
        where c.year_id = ${year.id} ${mine} group by c.id order by c.level, c.section`) : [],
      seesClasses ? query<{ date: string; rate: number }>(db, sql`
        select * from (select a.date::text as date,
          round(100.0 * count(*) filter (where a.status in ('present','late')) / count(*), 1)::float rate
          from attendance a join enrollments e on e.id = a.enrollment_id join classes c on c.id = e.class_id
          where e.year_id = ${year.id} ${mine} group by a.date order by a.date desc limit 15) t order by date`) : [],
      seesClasses ? query<{ id: string; name: string; level: number; section: string; guardianName: string; guardianPhone: string }>(db, sql`
        select s.id, s.first_name || ' ' || s.last_name as name, c.level, c.section,
          s.guardian_name as "guardianName", s.guardian_phone as "guardianPhone"
        from attendance a join enrollments e on e.id = a.enrollment_id join students s on s.id = e.student_id
        join classes c on c.id = e.class_id
        where e.year_id = ${year.id} and a.date = ${day} and a.status = 'absent' ${mine}
        order by c.level, c.section, s.last_name limit 60`) : [],
      seesClasses && openTerms ? query<{ classSubjectId: string; classId: string; level: number; section: string; subject: string; teacher: string | null; term: string; entered: number; students: number }>(db, sql`
        select cs.id as "classSubjectId", c.id as "classId", c.level, c.section, sub.name subject, u.name teacher, t.term,
          (select count(*) from scores sc join enrollments e on e.id = sc.enrollment_id and e.class_id = c.id
            join students s on s.id = e.student_id and s.status = 'active'
            where sc.class_subject_id = cs.id and sc.term = t.term)::int entered,
          (select count(*) from enrollments e join students s on s.id = e.student_id
            where e.class_id = c.id and s.status = 'active')::int students
        from class_subjects cs join classes c on c.id = cs.class_id join subjects sub on sub.id = cs.subject_id
        left join users u on u.id = cs.teacher_id
        cross join (values ${sql.join(openTerms.map((t) => sql`(${t}::text)`), sql`, `)}) t(term)
        where c.year_id = ${year.id} ${role === "teacher" ? sql`and cs.teacher_id = ${me}` : sql``}
        order by c.level, c.section, sub.name`) : [],
      seesMoney ? query<{ billed: string; discounts: string; paid: string }>(db, sql`
        select (select coalesce(sum(f.amount),0) from enrollments e join classes c on c.id = e.class_id
            join fee_items f on f.year_id = e.year_id and c.level between f.from_level and f.to_level
            where e.year_id = ${year.id}) billed,
          (select coalesce(sum(discount),0) from enrollments where year_id = ${year.id}) discounts,
          (select coalesce(sum(p.credited),0) from payments p join enrollments e on e.id = p.enrollment_id
            where e.year_id = ${year.id} and p.voided_at is null) paid`) : [],
      seesMoney ? query<{ month: string; total: string }>(db, sql`
        select to_char(p.paid_on, 'YYYY-MM') as month, sum(p.credited) total from payments p
        join enrollments e on e.id = p.enrollment_id
        where e.year_id = ${year.id} and p.voided_at is null group by 1 order by 1`) : [],
      seesMoney ? query<{ id: string; receiptNo: number; amount: string; currency: string; method: string; paidOn: string; name: string }>(db, sql`
        select p.id, p.receipt_no as "receiptNo", p.amount, p.currency, p.method, p.paid_on::text as "paidOn",
          s.first_name || ' ' || s.last_name as name
        from payments p join enrollments e on e.id = p.enrollment_id join students s on s.id = e.student_id
        where p.school_id = ${schoolId} and p.voided_at is null order by p.receipt_no desc limit 6`) : [],
    ]);
    return {
      today: day,
      girls: counts.find((c) => c.sex === "F")?.n ?? 0,
      boys: counts.find((c) => c.sex === "M")?.n ?? 0,
      classes: classRows, trend, absent, marking,
      fees: fees[0] ? {
        expected: Number(fees[0].billed) - Number(fees[0].discounts), paid: Number(fees[0].paid),
        months: months.map((m) => ({ month: m.month, total: Number(m.total) })),
        recent: recent.map((r) => ({ ...r, amount: Number(r.amount) })),
      } : null,
    };
  });

  // Subjects ----------------------------------------------------------------

  app.get("/api/subjects", (req) =>
    db.select({ id: subjects.id, name: subjects.name }).from(subjects)
      .where(eq(subjects.schoolId, req.school.id)).orderBy(asc(subjects.name)));

  app.post("/api/subjects", { preHandler: allow("admin", "registrar") }, async (req) => {
    const { name } = parse(z.object({ name: required(60) }), req.body);
    const [dupe] = await db.select().from(subjects)
      .where(and(eq(subjects.schoolId, req.school.id), sql`lower(${subjects.name}) = lower(${name})`));
    if (dupe) return dupe;
    const [s] = await db.insert(subjects).values({ schoolId: req.school.id, name }).returning();
    return s;
  });

  app.get("/api/classes", async (req) => {
    const { yearId } = parse(z.object({ yearId: uuid.optional() }), req.query);
    const yid = yearId ?? (await currentYear(db, req.school.id)).id;
    const me = req.user.id;
    return query(db, sql`
      select c.id, c.level, c.section, c.sponsor_id as "sponsorId", u.name as sponsor,
        (select count(*) from enrollments e join students s on s.id = e.student_id
          where e.class_id = c.id and s.status = 'active')::int students,
        (select count(*) from class_subjects cs where cs.class_id = c.id)::int subjects
      from classes c left join users u on u.id = c.sponsor_id
      where c.school_id = ${req.school.id} and c.year_id = ${yid}
      ${req.user.role === "teacher" ? sql`and (c.sponsor_id = ${me} or exists (select 1 from class_subjects x where x.class_id = c.id and x.teacher_id = ${me}))` : sql``}
      order by c.level, c.section`);
  });
}
