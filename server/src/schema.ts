import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, index, integer, pgTable, real, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import type {
  AttendanceStatus, Currency, PaymentMethod, Role, StudentStatus, Term,
} from "@shared/domain";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const cents = (name: string) => bigint(name, { mode: "number" });

export const schools = pgTable("schools", {
  id: id(),
  name: text("name").notNull(),
  county: text("county").notNull(),
  city: text("city").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  motto: text("motto").notNull().default(""),
  principal: text("principal").notNull().default(""),
  passMark: integer("pass_mark").notNull().default(70),
  examWeight: integer("exam_weight").notNull().default(50),
  /** Currency fees are billed in. Payments may arrive in either. */
  currency: text("currency").$type<Currency>().notNull().default("USD"),
  /** LRD cents per 1 USD. */
  rate: integer("rate").notNull().default(19000),
  nextStudentNo: integer("next_student_no").notNull().default(1),
  nextReceiptNo: integer("next_receipt_no").notNull().default(1),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  createdAt: createdAt(),
});

const schoolId = () => uuid("school_id").notNull().references(() => schools.id, { onDelete: "cascade" });

export const users = pgTable("users", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  email: text("email").unique(),
  phone: text("phone").unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").$type<Role>().notNull(),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  lastSignIn: timestamp("last_sign_in", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index("users_school").on(t.schoolId),
  check("users_contact", sql`${t.email} is not null or ${t.phone} is not null`),
]);

/** Codes the platform owner hands out. Each lets one school join. */
export const invites = pgTable("invites", {
  id: id(),
  code: text("code").notNull().unique(),
  note: text("note").notNull(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "set null" }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("sessions_user").on(t.userId)]);

export const years = pgTable("academic_years", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
  startsOn: date("starts_on").notNull(),
  endsOn: date("ends_on").notNull(),
  isCurrent: boolean("is_current").notNull().default(true),
  /** Marking periods teachers may still enter marks for. */
  openTerms: text("open_terms").array().$type<Term[]>().notNull().default(sql`'{p1}'`),
}, (t) => [
  uniqueIndex("years_name").on(t.schoolId, t.name),
  uniqueIndex("years_one_current").on(t.schoolId).where(sql`${t.isCurrent}`),
]);

export const classes = pgTable("classes", {
  id: id(),
  schoolId: schoolId(),
  yearId: uuid("year_id").notNull().references(() => years.id, { onDelete: "cascade" }),
  level: integer("level").notNull(),
  section: text("section").notNull().default(""),
  sponsorId: uuid("sponsor_id").references(() => users.id),
}, (t) => [uniqueIndex("classes_unique").on(t.yearId, t.level, t.section)]);

export const subjects = pgTable("subjects", {
  id: id(),
  schoolId: schoolId(),
  name: text("name").notNull(),
}, (t) => [uniqueIndex("subjects_name").on(t.schoolId, t.name)]);

export const classSubjects = pgTable("class_subjects", {
  id: id(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id),
  teacherId: uuid("teacher_id").references(() => users.id),
}, (t) => [uniqueIndex("class_subjects_unique").on(t.classId, t.subjectId)]);

export const students = pgTable("students", {
  id: id(),
  schoolId: schoolId(),
  studentNo: text("student_no").notNull(),
  firstName: text("first_name").notNull(),
  middleName: text("middle_name").notNull().default(""),
  lastName: text("last_name").notNull(),
  sex: text("sex").$type<"F" | "M">().notNull(),
  birthDate: date("birth_date"),
  address: text("address").notNull().default(""),
  county: text("county").notNull().default(""),
  guardianName: text("guardian_name").notNull().default(""),
  guardianPhone: text("guardian_phone").notNull().default(""),
  guardianRelation: text("guardian_relation").notNull().default(""),
  status: text("status").$type<StudentStatus>().notNull().default("active"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("students_no").on(t.schoolId, t.studentNo),
  index("students_name").on(t.schoolId, t.lastName, t.firstName),
]);

export const enrollments = pgTable("enrollments", {
  id: id(),
  schoolId: schoolId(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  yearId: uuid("year_id").notNull().references(() => years.id, { onDelete: "cascade" }),
  classId: uuid("class_id").notNull().references(() => classes.id),
  /** Scholarship or discount, in the school's billing currency. */
  discount: cents("discount").notNull().default(0),
  discountNote: text("discount_note").notNull().default(""),
}, (t) => [
  uniqueIndex("enrollments_unique").on(t.studentId, t.yearId),
  index("enrollments_class").on(t.classId),
  index("enrollments_year").on(t.yearId),
]);

export const attendance = pgTable("attendance", {
  id: id(),
  enrollmentId: uuid("enrollment_id").notNull().references(() => enrollments.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  status: text("status").$type<AttendanceStatus>().notNull(),
  markedBy: uuid("marked_by").references(() => users.id),
}, (t) => [
  uniqueIndex("attendance_unique").on(t.enrollmentId, t.date),
  index("attendance_date").on(t.date),
]);

export const scores = pgTable("scores", {
  id: id(),
  enrollmentId: uuid("enrollment_id").notNull().references(() => enrollments.id, { onDelete: "cascade" }),
  classSubjectId: uuid("class_subject_id").notNull().references(() => classSubjects.id),
  term: text("term").$type<Term>().notNull(),
  score: real("score").notNull(),
  enteredBy: uuid("entered_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("scores_unique").on(t.enrollmentId, t.classSubjectId, t.term),
  index("scores_class_subject").on(t.classSubjectId),
  check("scores_range", sql`${t.score} >= 0 and ${t.score} <= 100`),
]);

export const feeItems = pgTable("fee_items", {
  id: id(),
  schoolId: schoolId(),
  yearId: uuid("year_id").notNull().references(() => years.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amount: cents("amount").notNull(),
  /** Inclusive range of grade levels this fee applies to. */
  fromLevel: integer("from_level").notNull(),
  toLevel: integer("to_level").notNull(),
}, (t) => [index("fee_items_year").on(t.yearId)]);

/** Payments are never edited or deleted. A mistake is voided, with a reason. */
export const payments = pgTable("payments", {
  id: id(),
  schoolId: schoolId(),
  enrollmentId: uuid("enrollment_id").notNull().references(() => enrollments.id),
  receiptNo: integer("receipt_no").notNull(),
  amount: cents("amount").notNull(),
  currency: text("currency").$type<Currency>().notNull(),
  /** Exchange rate on the day, fixed so old receipts never change. */
  rate: integer("rate").notNull(),
  /** Amount credited in the billing currency. */
  credited: cents("credited").notNull(),
  method: text("method").$type<PaymentMethod>().notNull(),
  reference: text("reference").notNull().default(""),
  paidOn: date("paid_on").notNull(),
  receivedBy: uuid("received_by").references(() => users.id),
  /** Made by the client, so a retry on a bad connection cannot pay twice. */
  clientKey: uuid("client_key").notNull(),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidReason: text("void_reason").notNull().default(""),
  voidedBy: uuid("voided_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("payments_receipt").on(t.schoolId, t.receiptNo),
  uniqueIndex("payments_client_key").on(t.schoolId, t.clientKey),
  index("payments_enrollment").on(t.enrollmentId),
  index("payments_paid_on").on(t.schoolId, t.paidOn),
]);
