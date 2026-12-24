/** Fills an empty database with a made-up school for demos: npm run seed */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { convert, divisionOf, levelName, SUBJECT_PRESETS, type Term } from "@shared/domain";
import { hashPassword } from "./auth";
import { openDb } from "./db";
import * as t from "./schema";

const PASSWORD = "demo-school-1";
// Small fixed generator, so every run gives the same school.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]!;
const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

const { db, close } = await openDb(process.env.DATABASE_URL);
if ((await db.select().from(t.users).where(eq(t.users.email, "admin@demo.school"))).length) {
  console.log("The demo school is already here.");
  await close();
  process.exit(0);
}

const now = new Date();
const startYear = now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const yearStart = `${startYear}-09-07`;
const passwordHash = await hashPassword(PASSWORD);

await db.transaction(async (tx) => {
  const [school] = await tx.insert(t.schools).values({
    name: "Mount Barclay Demonstration School", county: "Montserrado", city: "Mount Barclay", phone: "+231770000100",
    email: "office@demo.school", motto: "Learn well, serve well", principal: "Comfort Dolo",
    currency: "USD", rate: 19000, onboardedAt: now,
  }).returning();
  const schoolId = school!.id;
  const person = (name: string, email: string, role: "admin" | "registrar" | "bursar" | "teacher") =>
    ({ schoolId, name, email: `${email}@demo.school`, role, passwordHash });
  const staff = await tx.insert(t.users).values([
    person("Comfort Dolo", "admin", "admin"), person("Emmanuel Kpadeh", "registrar", "registrar"),
    person("Hawa Kromah", "bursar", "bursar"), person("Joseph Tokpah", "teacher", "teacher"),
    person("Martha Gaye", "mgaye", "teacher"), person("Prince Sumo", "psumo", "teacher"),
    person("Fatu Massaquoi", "fmassaquoi", "teacher"),
  ]).returning();
  const [admin, , bursar, ...teachers] = staff;

  const [year] = await tx.insert(t.years).values({
    schoolId, name: `${startYear}/${startYear + 1}`, startsOn: yearStart, endsOn: `${startYear + 1}-07-02`, openTerms: ["p3"],
  }).returning();
  const plan = [[4, ""], [6, ""], [9, ""], [10, "A"], [10, "B"], [12, ""], [15, ""]] as const;
  const names = [...new Set(plan.flatMap(([l]) => SUBJECT_PRESETS[divisionOf(l)]))];
  const subs = await tx.insert(t.subjects).values(names.map((name) => ({ schoolId, name }))).returning();
  await tx.insert(t.feeItems).values([
    { schoolId, yearId: year!.id, name: "Registration", amount: 2500, fromLevel: 1, toLevel: 15 },
    { schoolId, yearId: year!.id, name: "Tuition, elementary", amount: 18000, fromLevel: 1, toLevel: 9 },
    { schoolId, yearId: year!.id, name: "Tuition, junior and senior high", amount: 26000, fromLevel: 10, toLevel: 15 },
    { schoolId, yearId: year!.id, name: "WASSCE preparation", amount: 6000, fromLevel: 15, toLevel: 15 },
  ]);

  const girls = ["Blessing", "Princess", "Musu", "Garmai", "Kebbeh", "Patience", "Mercy", "Hawa", "Decontee", "Grace", "Famatta", "Ruth"];
  const boys = ["Emmanuel", "Varney", "Moses", "Abraham", "Flomo", "Junior", "Saah", "Samuel", "Boakai", "Prince", "Morris", "Alvin"];
  const last = ["Kollie", "Johnson", "Flomo", "Sirleaf", "Weah", "Toe", "Cooper", "Kamara", "Nyanfor", "Paye", "Zeon", "Togba", "Barclay", "Mulbah", "Sackie", "Wleh"];
  const days: string[] = [];
  for (let d = new Date(now); days.length < 15 && iso(d) >= yearStart; d = new Date(d.getTime() - 864e5))
    if (d.getUTCDay() % 6) days.push(iso(d));

  let studentNo = 1, receiptNo = 1;
  for (const [ci, [level, section]] of plan.entries()) {
    const [cls] = await tx.insert(t.classes).values({
      schoolId, yearId: year!.id, level, section, sponsorId: teachers[ci % teachers.length]!.id,
    }).returning();
    const own = SUBJECT_PRESETS[divisionOf(level)];
    const cs = await tx.insert(t.classSubjects).values(subs.filter((s) => own.includes(s.name)).map((s, i) => ({
      classId: cls!.id, subjectId: s.id, teacherId: teachers[(i + ci) % teachers.length]!.id,
    }))).returning();
    const size = 16 + Math.floor(rnd() * 9);
    const kids = await tx.insert(t.students).values(Array.from({ length: size }, () => {
      const sex = rnd() < 0.5 ? "F" as const : "M" as const;
      const lastName = pick(last);
      const no = studentNo++;
      return {
        schoolId, studentNo: String(no).padStart(4, "0"), firstName: pick(sex === "F" ? girls : boys), lastName, sex,
        birthDate: `${startYear - level - 3}-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`,
        address: "Mount Barclay", county: "Montserrado", guardianName: `${pick([...girls, ...boys])} ${lastName}`,
        guardianPhone: `+2317700${String(10000 + no)}`, guardianRelation: pick(["Mother", "Father", "Aunt", "Uncle"]),
      };
    })).returning();
    const enr = await tx.insert(t.enrollments).values(kids.map((s, i) => ({
      schoolId, studentId: s.id, yearId: year!.id, classId: cls!.id,
      ...(i === 3 ? { discount: 5000, discountNote: "Staff child" } : {}),
    }))).returning();

    // The last two classes have not been marked today, so the dashboard has something to chase.
    const att = enr.flatMap((e) => days.filter((d) => !(ci >= 5 && d === iso(now))).map((date) => {
      const x = rnd();
      return { enrollmentId: e.id, date, markedBy: teachers[0]!.id,
        status: x < 0.9 ? "present" as const : x < 0.95 ? "absent" as const : x < 0.98 ? "late" as const : "excused" as const };
    }));
    for (const c of chunks(att, 1000)) await tx.insert(t.attendance).values(c);

    const marks = enr.flatMap((e) => {
      const ability = 62 + rnd() * 30;
      return cs.flatMap((s, si) => (["p1", "p2", "p3"] as Term[]).filter((p) => p !== "p3" || (si + ci) % 3 === 0).map((term) => ({
        enrollmentId: e.id, classSubjectId: s.id, term, enteredBy: s.teacherId,
        score: Math.max(45, Math.min(99, Math.round(ability + (rnd() - 0.5) * 22))),
      })));
    });
    for (const c of chunks(marks, 1000)) await tx.insert(t.scores).values(c);

    const owed = (level >= 10 ? 28500 : 20500) + (level === 15 ? 6000 : 0);
    const span = Math.max(1, Math.floor((now.getTime() - Date.parse(yearStart)) / 864e5));
    const pays = enr.flatMap((e) => {
      const n = Math.floor(rnd() * 4);
      return Array.from({ length: n }, (_, k) => {
        const inLrd = rnd() < 0.55;
        const usd = Math.round((owed * (k ? 0.2 : 0.4)) / 500) * 500;
        const amount = inLrd ? convert(usd, "USD", "LRD", 19000) : usd;
        const method = inLrd ? pick(["cash", "orange_money", "mtn_momo"] as const) : pick(["cash", "bank"] as const);
        return {
          schoolId, enrollmentId: e.id, receiptNo: 0, amount, currency: inLrd ? "LRD" as const : "USD" as const, rate: 19000,
          credited: usd, method, reference: method === "cash" ? "" : String(Math.floor(1e8 + rnd() * 9e8)),
          paidOn: iso(new Date(Date.parse(yearStart) + Math.floor(rnd() * rnd() * span) * 864e5)),
          receivedBy: bursar!.id, clientKey: randomUUID(),
        };
      });
    }).sort((a, b) => a.paidOn.localeCompare(b.paidOn));
    if (pays.length) await tx.insert(t.payments).values(pays.map((p) => ({ ...p, receiptNo: receiptNo++ })));
  }
  await tx.update(t.schools).set({ nextStudentNo: studentNo, nextReceiptNo: receiptNo }).where(eq(t.schools.id, schoolId));
  console.log(`Made ${school!.name}: ${studentNo - 1} students in ${plan.length} classes (${levelName(plan[0]![0])} to ${levelName(15)}).`);
  console.log(`Sign in as ${admin!.email}, registrar@, bursar@ or teacher@demo.school with the password ${PASSWORD}`);
});
await close();
