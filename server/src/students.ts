import { and, asc, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { normalizePhone, STUDENT_STATUSES } from "@shared/domain";
import { query, type DB } from "./db";
import { allow, HttpError, idParam, isoDate, parse, required, text, today, uuid } from "./http";
import { checkClassAccess, currentYear, getClass, getStudent } from "./lookup";
import { classes, enrollments, schools, students, years } from "./schema";

const phone = text(40).transform((v, ctx) => {
  if (!v) return "";
  const p = normalizePhone(v);
  if (!p) { ctx.addIssue({ code: "custom", message: "is not a phone number we recognise" }); return z.NEVER; }
  return p;
});
const fields = z.object({
  firstName: required(60), middleName: text(60).default(""), lastName: required(60),
  sex: z.enum(["F", "M"], "choose girl or boy"),
  birthDate: isoDate.refine((d) => d < today(), "must be in the past").nullable().default(null),
  address: text(160).default(""), county: text(40).default(""),
  guardianName: text(100).default(""), guardianPhone: phone.default(""), guardianRelation: text(40).default(""),
});
const PAGE = 50;

export function studentRoutes(app: FastifyInstance, db: DB) {
  app.get("/api/students", async (req) => {
    const p = parse(z.object({
      q: text(80).default(""), classId: uuid.optional(),
      status: z.enum(STUDENT_STATUSES).default("active"), page: z.coerce.number().int().min(1).default(1),
    }), req.query);
    const year = await currentYear(db, req.school.id);
    const me = req.user.id;
    const like = `%${p.q.replace(/[\\%_]/g, "\\$&")}%`;
    const where = sql`s.school_id = ${req.school.id} and s.status = ${p.status}
      ${p.classId ? sql`and e.class_id = ${p.classId}` : sql``}
      ${p.q ? sql`and (concat_ws(' ', s.first_name, nullif(s.middle_name,''), s.last_name) ilike ${like}
        or concat_ws(' ', s.first_name, s.last_name) ilike ${like}
        or s.student_no ilike ${like} or s.guardian_phone ilike ${like})` : sql``}
      ${req.user.role === "teacher" ? sql`and (c.sponsor_id = ${me} or exists
        (select 1 from class_subjects x where x.class_id = c.id and x.teacher_id = ${me}))` : sql``}`;
    const from = sql`from students s
      left join enrollments e on e.student_id = s.id and e.year_id = ${year.id}
      left join classes c on c.id = e.class_id`;
    const [rows, [count]] = await Promise.all([
      query(db, sql`select s.id, s.student_no as "studentNo", s.first_name as "firstName", s.middle_name as "middleName",
        s.last_name as "lastName", s.sex, s.guardian_name as "guardianName", s.guardian_phone as "guardianPhone",
        s.status, e.id as "enrollmentId", c.id as "classId", c.level, c.section
        ${from} where ${where} order by s.last_name, s.first_name, s.id limit ${PAGE} offset ${(p.page - 1) * PAGE}`),
      query<{ n: number }>(db, sql`select count(*)::int n ${from} where ${where}`),
    ]);
    return { rows, total: count!.n, pageSize: PAGE };
  });

  /** Reserves `count` consecutive student numbers for the school. */
  async function reserveNumbers(tx: DB, schoolId: string, count: number) {
    const [r] = await tx.update(schools).set({ nextStudentNo: sql`${schools.nextStudentNo} + ${count}` })
      .where(eq(schools.id, schoolId)).returning({ next: schools.nextStudentNo });
    const first = r!.next - count;
    return (i: number) => String(first + i).padStart(4, "0");
  }

  async function classInCurrentYear(schoolId: string, classId: string) {
    const [cls, year] = [await getClass(db, schoolId, classId), await currentYear(db, schoolId)];
    if (cls.yearId !== year.id) throw new HttpError(400, "Choose a class in the current academic year.");
    return cls;
  }

  app.post("/api/students", { preHandler: allow("admin", "registrar") }, async (req) => {
    const { classId, ...b } = parse(fields.extend({ classId: uuid }), req.body);
    const schoolId = req.school.id;
    const cls = await classInCurrentYear(schoolId, classId);
    return db.transaction(async (tx) => {
      const no = await reserveNumbers(tx, schoolId, 1);
      const [s] = await tx.insert(students).values({ schoolId, studentNo: no(0), ...b }).returning();
      await tx.insert(enrollments).values({ schoolId, studentId: s!.id, yearId: cls.yearId, classId });
      return s!;
    });
  });

  app.post("/api/students/import", { preHandler: allow("admin", "registrar") }, async (req) => {
    const { rows } = parse(z.object({ rows: z.array(fields.extend({ classId: uuid })).min(1).max(1000) }), req.body);
    const schoolId = req.school.id;
    const year = await currentYear(db, schoolId);
    const ok = new Set((await db.select({ id: classes.id }).from(classes).where(eq(classes.yearId, year.id))).map((c) => c.id));
    if (rows.some((r) => !ok.has(r.classId))) throw new HttpError(400, "One of the classes is not in the current year.");
    await db.transaction(async (tx) => {
      const no = await reserveNumbers(tx, schoolId, rows.length);
      const made = await tx.insert(students)
        .values(rows.map(({ classId: _, ...r }, i) => ({ schoolId, studentNo: no(i), ...r })))
        .returning({ id: students.id, studentNo: students.studentNo });
      const byNo = new Map(made.map((m) => [m.studentNo, m.id]));
      await tx.insert(enrollments).values(rows.map((r, i) => ({
        schoolId, studentId: byNo.get(no(i))!, yearId: year.id, classId: r.classId,
      })));
    });
    return { added: rows.length };
  });

  app.get("/api/students/:id", async (req) => {
    const { id } = parse(idParam, req.params);
    const s = await getStudent(db, req.school.id, id);
    const history = await db.select({
      enrollmentId: enrollments.id, yearId: years.id, year: years.name, isCurrent: years.isCurrent,
      classId: classes.id, level: classes.level, section: classes.section,
      discount: enrollments.discount, discountNote: enrollments.discountNote,
    }).from(enrollments).innerJoin(years, eq(years.id, enrollments.yearId))
      .innerJoin(classes, eq(classes.id, enrollments.classId))
      .where(eq(enrollments.studentId, id)).orderBy(asc(years.startsOn));
    const now = history.find((h) => h.isCurrent);
    if (req.user.role === "teacher") {
      if (!now) throw new HttpError(403, "This student is not in one of your classes.");
      await checkClassAccess(db, req.user, await getClass(db, req.school.id, now.classId));
    }
    const seesMoney = req.user.role === "admin" || req.user.role === "bursar";
    const attendance = now && req.user.role !== "bursar" ? await query<{ status: string; n: number }>(db, sql`
      select status, count(*)::int n from attendance where enrollment_id = ${now.enrollmentId} group by status`) : [];
    return {
      student: s,
      history: history.map((h) => (seesMoney ? h : { ...h, discount: 0, discountNote: "" })),
      attendance: Object.fromEntries(attendance.map((a) => [a.status, a.n])),
    };
  });

  app.patch("/api/students/:id", { preHandler: allow("admin", "registrar") }, async (req) => {
    const { id } = parse(idParam, req.params);
    // Defaults belong to new students only: an update must not blank what it leaves out.
    const raw = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parse(fields.extend({ status: z.enum(STUDENT_STATUSES), classId: uuid }).partial(), raw);
    const { classId, ...b } = Object.fromEntries(Object.entries(parsed).filter(([k]) => k in raw)) as typeof parsed;
    await getStudent(db, req.school.id, id);
    const cls = classId ? await classInCurrentYear(req.school.id, classId) : null;
    await db.transaction(async (tx) => {
      if (Object.keys(b).length) await tx.update(students).set(b).where(eq(students.id, id));
      if (!cls) return;
      const [e] = await tx.select().from(enrollments)
        .where(and(eq(enrollments.studentId, id), eq(enrollments.yearId, cls.yearId)));
      if (!e) {
        await tx.insert(enrollments).values({ schoolId: req.school.id, studentId: id, yearId: cls.yearId, classId: cls.id });
      } else if (e.classId !== cls.id) {
        // Carry marks across for subjects both classes take.
        await tx.execute(sql`update scores sc set class_subject_id = n.id
          from class_subjects o join class_subjects n on n.subject_id = o.subject_id and n.class_id = ${cls.id}
          where sc.enrollment_id = ${e.id} and sc.class_subject_id = o.id and o.class_id = ${e.classId}`);
        await tx.update(enrollments).set({ classId: cls.id }).where(eq(enrollments.id, e.id));
      }
    });
    return { ok: true };
  });
}
