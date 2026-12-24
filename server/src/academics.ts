import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ATTENDANCE, LAST_LEVEL, TERMS, type Term } from "@shared/domain";
import { overall, positions, semesterAverage, yearAverage, type Scores } from "@shared/grading";
import { query, type DB } from "./db";
import { allow, forbidden, HttpError, idParam, isoDate, isUniqueViolation, parse, text, today, uuid, type School } from "./http";
import { checkClassAccess, checkStaff, currentYear, getClass, getClassSubject } from "./lookup";
import { attendance, classes, classSubjects, enrollments, scores, students, subjects, users, years } from "./schema";

const COLUMNS = [...TERMS, "s1", "s2", "year"] as const;

/** Everything needed to print a class's report cards: marks, averages and class positions. */
export async function classReport(db: DB, school: School, classId: string) {
  const [subs, roster, marks, att] = await Promise.all([
    db.select({ id: classSubjects.id, name: subjects.name }).from(classSubjects)
      .innerJoin(subjects, eq(subjects.id, classSubjects.subjectId))
      .where(eq(classSubjects.classId, classId)).orderBy(asc(subjects.name)),
    db.select({
      enrollmentId: enrollments.id, studentId: students.id, studentNo: students.studentNo, sex: students.sex,
      firstName: students.firstName, middleName: students.middleName, lastName: students.lastName, status: students.status,
    }).from(enrollments).innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(eq(enrollments.classId, classId), sql`${students.status} <> 'withdrawn'`))
      .orderBy(asc(students.lastName), asc(students.firstName)),
    db.select({ e: scores.enrollmentId, cs: scores.classSubjectId, term: scores.term, score: scores.score })
      .from(scores).innerJoin(classSubjects, eq(classSubjects.id, scores.classSubjectId))
      .where(eq(classSubjects.classId, classId)),
    query<{ e: string; status: string; n: number }>(db, sql`select a.enrollment_id e, a.status, count(*)::int n
      from attendance a join enrollments e on e.id = a.enrollment_id where e.class_id = ${classId} group by 1, 2`),
  ]);
  const byStudent = new Map<string, Map<string, Scores>>();
  for (const m of marks) {
    const s = byStudent.get(m.e) ?? byStudent.set(m.e, new Map()).get(m.e)!;
    const x = s.get(m.cs) ?? s.set(m.cs, {}).get(m.cs)!;
    x[m.term] = m.score;
  }
  const rows = roster.map((r) => {
    const lines = subs.map((sub) => {
      const s = byStudent.get(r.enrollmentId)?.get(sub.id) ?? {};
      return {
        subject: sub.name,
        marks: {
          ...s, s1: semesterAverage(s, 1, school), s2: semesterAverage(s, 2, school), year: yearAverage(s, school),
        } as Partial<Record<(typeof COLUMNS)[number], number | null>>,
      };
    });
    const averages = Object.fromEntries(COLUMNS.map((c) => [c, overall(lines.map((l) => l.marks[c]))]));
    const days = Object.fromEntries(att.filter((a) => a.e === r.enrollmentId).map((a) => [a.status, a.n]));
    return { ...r, lines, averages, positions: {} as Record<string, number | null>, days };
  });
  for (const c of COLUMNS) {
    const pos = positions(rows.map((r) => r.averages[c] ?? null));
    rows.forEach((r, i) => { r.positions[c] = pos[i]!; });
  }
  return rows;
}

export function academicRoutes(app: FastifyInstance, db: DB) {
  const manage = { preHandler: allow("admin", "registrar") };
  const classFields = z.object({
    level: z.number().int().min(1).max(LAST_LEVEL), section: text(20), sponsorId: uuid.nullable(),
  });
  const dupe = (e: unknown): never => {
    if (isUniqueViolation(e)) throw new HttpError(409, "That grade and section already exists this year.");
    throw e;
  };

  app.post("/api/classes", manage, async (req) => {
    const b = parse(classFields.extend({ sponsorId: uuid.nullable().default(null), subjectIds: z.array(uuid).max(30).default([]) }), req.body);
    await checkStaff(db, req.school.id, b.sponsorId);
    const year = await currentYear(db, req.school.id);
    const own = b.subjectIds.length ? await db.select({ id: subjects.id }).from(subjects)
      .where(and(eq(subjects.schoolId, req.school.id), inArray(subjects.id, b.subjectIds))) : [];
    return db.transaction(async (tx) => {
      const [c] = await tx.insert(classes).values({
        schoolId: req.school.id, yearId: year.id, level: b.level, section: b.section, sponsorId: b.sponsorId,
      }).returning();
      if (own.length) await tx.insert(classSubjects).values(own.map((s) => ({ classId: c!.id, subjectId: s.id })));
      return c!;
    }).catch(dupe);
  });

  app.patch("/api/classes/:id", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(classFields.partial(), req.body);
    await getClass(db, req.school.id, id);
    await checkStaff(db, req.school.id, b.sponsorId);
    if (Object.keys(b).length) await db.update(classes).set(b).where(eq(classes.id, id)).catch(dupe);
    return { ok: true };
  });

  app.delete("/api/classes/:id", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    await getClass(db, req.school.id, id);
    const [e] = await db.select({ id: enrollments.id }).from(enrollments).where(eq(enrollments.classId, id)).limit(1);
    if (e) throw new HttpError(409, "This class has students. Move them to another class first.");
    await db.delete(classes).where(eq(classes.id, id));
    return { ok: true };
  });

  app.get("/api/classes/:id", async (req) => {
    const { id } = parse(idParam, req.params);
    const cls = await getClass(db, req.school.id, id);
    await checkClassAccess(db, req.user, cls);
    const [[extra], subs, roster] = await Promise.all([
      db.select({ sponsor: users.name, year: years.name, isCurrent: years.isCurrent }).from(classes)
        .innerJoin(years, eq(years.id, classes.yearId)).leftJoin(users, eq(users.id, classes.sponsorId))
        .where(eq(classes.id, id)),
      db.select({ id: classSubjects.id, name: subjects.name, teacherId: users.id, teacher: users.name })
        .from(classSubjects).innerJoin(subjects, eq(subjects.id, classSubjects.subjectId))
        .leftJoin(users, eq(users.id, classSubjects.teacherId))
        .where(eq(classSubjects.classId, id)).orderBy(asc(subjects.name)),
      db.select({
        id: students.id, enrollmentId: enrollments.id, studentNo: students.studentNo, sex: students.sex,
        firstName: students.firstName, middleName: students.middleName, lastName: students.lastName,
      }).from(enrollments).innerJoin(students, eq(students.id, enrollments.studentId))
        .where(and(eq(enrollments.classId, id), eq(students.status, "active")))
        .orderBy(asc(students.lastName), asc(students.firstName)),
    ]);
    return { ...cls, ...extra!, subjects: subs, roster };
  });

  app.post("/api/classes/:id/subjects", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    const { subjectId } = parse(z.object({ subjectId: uuid }), req.body);
    await getClass(db, req.school.id, id);
    const [s] = await db.select().from(subjects).where(and(eq(subjects.id, subjectId), eq(subjects.schoolId, req.school.id)));
    if (!s) throw new HttpError(404, "That subject was not found.");
    await db.insert(classSubjects).values({ classId: id, subjectId }).onConflictDoNothing();
    return { ok: true };
  });

  app.patch("/api/class-subjects/:id", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    const { teacherId } = parse(z.object({ teacherId: uuid.nullable() }), req.body);
    await getClassSubject(db, req.school.id, id);
    await checkStaff(db, req.school.id, teacherId);
    await db.update(classSubjects).set({ teacherId }).where(eq(classSubjects.id, id));
    return { ok: true };
  });

  app.delete("/api/class-subjects/:id", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    await getClassSubject(db, req.school.id, id);
    const [m] = await db.select({ id: scores.id }).from(scores).where(eq(scores.classSubjectId, id)).limit(1);
    if (m) throw new HttpError(409, "Marks have been entered for this subject, so it cannot be removed.");
    await db.delete(classSubjects).where(eq(classSubjects.id, id));
    return { ok: true };
  });

  // Attendance ---------------------------------------------------------------

  const marker = { preHandler: allow("admin", "registrar", "teacher") };

  app.get("/api/attendance", marker, async (req) => {
    const p = parse(z.object({ classId: uuid, date: isoDate }), req.query);
    await checkClassAccess(db, req.user, await getClass(db, req.school.id, p.classId));
    return query(db, sql`select e.id as "enrollmentId", s.first_name as "firstName", s.last_name as "lastName",
        s.student_no as "studentNo", a.status
      from enrollments e join students s on s.id = e.student_id
      left join attendance a on a.enrollment_id = e.id and a.date = ${p.date}
      where e.class_id = ${p.classId} and s.status = 'active' order by s.last_name, s.first_name`);
  });

  /** Safe to repeat: a queued offline save can arrive more than once. */
  app.put("/api/attendance", marker, async (req) => {
    const b = parse(z.object({
      classId: uuid, date: isoDate,
      entries: z.array(z.object({ enrollmentId: uuid, status: z.enum(ATTENDANCE) })).min(1).max(300),
    }), req.body);
    const cls = await getClass(db, req.school.id, b.classId);
    await checkClassAccess(db, req.user, cls);
    const year = await currentYear(db, req.school.id);
    if (cls.yearId !== year.id) throw new HttpError(400, "That class belongs to a past year.");
    if (b.date > today()) throw new HttpError(400, "You cannot take attendance for a day that has not come.");
    if (b.date < year.startsOn || b.date > year.endsOn)
      throw new HttpError(400, `That date is outside the ${year.name} academic year.`);
    const inClass = new Set((await db.select({ id: enrollments.id }).from(enrollments)
      .where(eq(enrollments.classId, cls.id))).map((e) => e.id));
    // A student may have moved class while this was waiting offline: save the rest.
    const entries = [...new Map(b.entries.filter((e) => inClass.has(e.enrollmentId)).map((e) => [e.enrollmentId, e])).values()];
    if (entries.length) await db.insert(attendance)
      .values(entries.map((e) => ({ ...e, date: b.date, markedBy: req.user.id })))
      .onConflictDoUpdate({
        target: [attendance.enrollmentId, attendance.date],
        set: { status: sql`excluded.status`, markedBy: sql`excluded.marked_by` },
      });
    return { saved: entries.length };
  });

  // Marks ----------------------------------------------------------------------

  app.get("/api/teaching", marker, async (req) => {
    const year = await currentYear(db, req.school.id);
    return query(db, sql`select cs.id, c.id as "classId", c.level, c.section, s.name as subject, u.name as teacher
      from class_subjects cs join classes c on c.id = cs.class_id join subjects s on s.id = cs.subject_id
      left join users u on u.id = cs.teacher_id
      where c.year_id = ${year.id} ${req.user.role === "teacher" ? sql`and cs.teacher_id = ${req.user.id}` : sql``}
      order by c.level, c.section, s.name`);
  });

  app.get("/api/gradebook/:id", marker, async (req) => {
    const { id } = parse(idParam, req.params);
    const { cs, cls } = await getClassSubject(db, req.school.id, id);
    if (req.user.role === "teacher" && cs.teacherId !== req.user.id) throw forbidden();
    const [roster, marks, [year]] = await Promise.all([
      db.select({
        enrollmentId: enrollments.id, studentNo: students.studentNo, firstName: students.firstName, lastName: students.lastName,
      }).from(enrollments).innerJoin(students, eq(students.id, enrollments.studentId))
        .where(and(eq(enrollments.classId, cls.id), eq(students.status, "active")))
        .orderBy(asc(students.lastName), asc(students.firstName)),
      db.select().from(scores).where(eq(scores.classSubjectId, id)),
      db.select().from(years).where(eq(years.id, cls.yearId)),
    ]);
    const map = new Map<string, Scores>();
    for (const m of marks) map.set(m.enrollmentId, { ...map.get(m.enrollmentId), [m.term]: m.score });
    const editable: Term[] = req.user.role === "admin" ? [...TERMS]
      : req.user.role === "teacher" && year!.isCurrent ? year!.openTerms : [];
    return { editable, rows: roster.map((r) => ({ ...r, scores: map.get(r.enrollmentId) ?? {} })) };
  });

  app.put("/api/scores", { preHandler: allow("admin", "teacher") }, async (req) => {
    const b = parse(z.object({
      classSubjectId: uuid, term: z.enum(TERMS),
      entries: z.array(z.object({
        enrollmentId: uuid,
        score: z.number().min(0, "marks run from 0 to 100").max(100, "marks run from 0 to 100").nullable(),
      })).min(1).max(300),
    }), req.body);
    const { cs, cls } = await getClassSubject(db, req.school.id, b.classSubjectId);
    if (req.user.role === "teacher") {
      if (cs.teacherId !== req.user.id) throw forbidden();
      const [year] = await db.select().from(years).where(eq(years.id, cls.yearId));
      if (!year!.isCurrent || !year!.openTerms.includes(b.term))
        throw new HttpError(403, "This marking period is closed. Ask your administrator to open it.");
    }
    const inClass = new Set((await db.select({ id: enrollments.id }).from(enrollments)
      .where(eq(enrollments.classId, cls.id))).map((e) => e.id));
    if (b.entries.some((e) => !inClass.has(e.enrollmentId)))
      throw new HttpError(400, "A student on this list has moved to another class. Reload the page.");
    const entries = [...new Map(b.entries.map((e) => [e.enrollmentId, e])).values()];
    const set = entries.filter((e) => e.score != null);
    const clear = entries.filter((e) => e.score == null).map((e) => e.enrollmentId);
    await db.transaction(async (tx) => {
      if (set.length) await tx.insert(scores).values(set.map((e) => ({
        enrollmentId: e.enrollmentId, classSubjectId: cs.id, term: b.term,
        score: Math.round(e.score! * 10) / 10, enteredBy: req.user.id,
      }))).onConflictDoUpdate({
        target: [scores.enrollmentId, scores.classSubjectId, scores.term],
        set: { score: sql`excluded.score`, enteredBy: sql`excluded.entered_by`, updatedAt: new Date() },
      });
      if (clear.length) await tx.delete(scores).where(and(
        eq(scores.classSubjectId, cs.id), eq(scores.term, b.term), inArray(scores.enrollmentId, clear)));
    });
    return { ok: true };
  });

  app.get("/api/classes/:id/reports", marker, async (req) => {
    const { id } = parse(idParam, req.params);
    const cls = await getClass(db, req.school.id, id);
    await checkClassAccess(db, req.user, cls, true);
    const [[info], rows] = await Promise.all([
      db.select({ year: years.name, sponsor: users.name }).from(classes)
        .innerJoin(years, eq(years.id, classes.yearId)).leftJoin(users, eq(users.id, classes.sponsorId))
        .where(eq(classes.id, id)),
      classReport(db, req.school, id),
    ]);
    return { level: cls.level, section: cls.section, ...info!, rows };
  });

  // Promotion ------------------------------------------------------------------

  app.get("/api/promotion/:id", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    const cls = await getClass(db, req.school.id, id);
    const year = await currentYear(db, req.school.id);
    if (cls.yearId === year.id) throw new HttpError(400, "Open the next academic year before placing this class.");
    const [rows, placed] = await Promise.all([
      classReport(db, req.school, id),
      db.select({ studentId: enrollments.studentId, classId: enrollments.classId }).from(enrollments).where(eq(enrollments.yearId, year.id)),
    ]);
    const where = new Map(placed.map((p) => [p.studentId, p.classId]));
    return {
      level: cls.level, section: cls.section,
      rows: rows.map((r) => ({
        studentId: r.studentId, name: `${r.firstName} ${r.lastName}`, studentNo: r.studentNo, status: r.status,
        average: r.averages.year ?? null,
        failed: r.lines.filter((l) => l.marks.year != null && l.marks.year < req.school.passMark).length,
        placedIn: where.get(r.studentId) ?? null,
      })),
    };
  });

  app.post("/api/promotion/:id", manage, async (req) => {
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({
      entries: z.array(z.object({ studentId: uuid, to: z.union([uuid, z.literal("graduate"), z.literal("withdraw")]) })).min(1).max(300),
    }), req.body);
    const cls = await getClass(db, req.school.id, id);
    const year = await currentYear(db, req.school.id);
    if (cls.yearId === year.id) throw new HttpError(400, "Open the next academic year before placing this class.");
    const from = new Set((await db.select({ id: enrollments.studentId }).from(enrollments).where(eq(enrollments.classId, id))).map((e) => e.id));
    const targets = new Set((await db.select({ id: classes.id }).from(classes).where(eq(classes.yearId, year.id))).map((c) => c.id));
    for (const e of b.entries) {
      if (!from.has(e.studentId)) throw new HttpError(400, "A student on this list is not in that class.");
      if (e.to !== "graduate" && e.to !== "withdraw" && !targets.has(e.to)) throw new HttpError(400, "Choose a class in the current year.");
    }
    await db.transaction(async (tx) => {
      for (const [to, status] of [["graduate", "graduated"], ["withdraw", "withdrawn"]] as const) {
        const ids = b.entries.filter((e) => e.to === to).map((e) => e.studentId);
        if (ids.length) await tx.update(students).set({ status }).where(inArray(students.id, ids));
      }
      const place = b.entries.filter((e) => targets.has(e.to));
      if (place.length) await tx.insert(enrollments)
        .values(place.map((e) => ({ schoolId: req.school.id, studentId: e.studentId, yearId: year.id, classId: e.to })))
        .onConflictDoNothing();
    });
    return { ok: true };
  });
}
