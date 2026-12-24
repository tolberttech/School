/** Every lookup takes the caller's school id: nothing is ever fetched by id alone. */
import { and, eq } from "drizzle-orm";
import type { DB } from "./db";
import { forbidden, HttpError, notFound, type User } from "./http";
import { classes, classSubjects, enrollments, students, users, years } from "./schema";

export async function currentYear(db: DB, schoolId: string) {
  const [y] = await db.select().from(years).where(and(eq(years.schoolId, schoolId), eq(years.isCurrent, true)));
  if (!y) throw new HttpError(409, "Finish setting up your school first.");
  return y;
}

export async function getClass(db: DB, schoolId: string, id: string) {
  const [c] = await db.select().from(classes).where(and(eq(classes.id, id), eq(classes.schoolId, schoolId)));
  if (!c) throw notFound("That class");
  return c;
}

export async function getStudent(db: DB, schoolId: string, id: string) {
  const [s] = await db.select().from(students).where(and(eq(students.id, id), eq(students.schoolId, schoolId)));
  if (!s) throw notFound("That student");
  return s;
}

export async function getEnrollment(db: DB, schoolId: string, id: string) {
  const [e] = await db.select().from(enrollments).where(and(eq(enrollments.id, id), eq(enrollments.schoolId, schoolId)));
  if (!e) throw notFound("That enrollment");
  return e;
}

export async function getClassSubject(db: DB, schoolId: string, id: string) {
  const [r] = await db.select({ cs: classSubjects, cls: classes }).from(classSubjects)
    .innerJoin(classes, eq(classes.id, classSubjects.classId))
    .where(and(eq(classSubjects.id, id), eq(classes.schoolId, schoolId)));
  if (!r) throw notFound("That subject");
  return r;
}

export async function checkStaff(db: DB, schoolId: string, id: string | null | undefined) {
  if (!id) return;
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.schoolId, schoolId)));
  if (!u) throw notFound("That staff member");
}

/** Teachers see only the classes they sponsor or teach in. */
export async function checkClassAccess(db: DB, user: User, cls: typeof classes.$inferSelect, sponsorOnly = false) {
  if (user.role !== "teacher" || cls.sponsorId === user.id) return;
  if (!sponsorOnly) {
    const [t] = await db.select({ id: classSubjects.id }).from(classSubjects)
      .where(and(eq(classSubjects.classId, cls.id), eq(classSubjects.teacherId, user.id))).limit(1);
    if (t) return;
  }
  throw forbidden();
}
