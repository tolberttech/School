import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "../src/app";
import { openDb } from "../src/db";

let app: FastifyInstance;
let close: () => Promise<unknown>;
const run = randomUUID().slice(0, 8);
const day = new Date().toISOString().slice(0, 10);
const y = Number(day.slice(0, 4));

type Client = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown) => Promise<{ status: number; body: any }>;
function client(): Client {
  let cookie = "";
  return async (method, url, body) => {
    const r = await app.inject({ method, url: `/api${url}`, headers: { cookie }, ...(body ? { payload: body as object } : {}) });
    const c = r.cookies[0] as { name: string; value: string } | undefined;
    if (c) cookie = `${c.name}=${c.value}`;
    return { status: r.statusCode, body: r.json() };
  };
}

async function makeSchool(tag: string) {
  const c = client();
  const s = await c("POST", "/auth/signup", {
    schoolName: `School ${tag}`, county: "Nimba", name: "Head", identifier: `${tag}-${run}@test.lr`, password: "correct horse",
  });
  expect(s.status).toBe(200);
  const setup = await c("POST", "/setup", {
    school: { name: `School ${tag}`, county: "Nimba", city: "Ganta", phone: "", email: "", motto: "", principal: "",
      passMark: 70, examWeight: 50, currency: "USD", rate: 19000 },
    year: { name: "Now", startsOn: `${y - 1}-01-01`, endsOn: `${y + 1}-12-31` },
    classes: [
      { level: 10, section: "A", subjects: ["English", "Mathematics"] },
      { level: 10, section: "B", subjects: ["English", "Civics"] },
      { level: 15, section: "", subjects: ["English"] },
    ],
    fees: [{ name: "Tuition", amount: 200_00, fromLevel: 10, toLevel: 12 }, { name: "Registration", amount: 25_00, fromLevel: 1, toLevel: 15 }],
  });
  expect(setup.body).toEqual({ ok: true });
  const classes = (await c("GET", "/classes")).body;
  return { c, classes, a: classes[0].id as string, b: classes[1].id as string };
}

/** Someone signed in to an ordinary school, made while sign-up needs a code. */
async function makeSchoolAsUser() {
  const [password, c] = [process.env.OWNER_PASSWORD, client()];
  delete process.env.OWNER_PASSWORD;
  await c("POST", "/auth/signup", { schoolName: "Plain", county: "Bong", name: "Head", identifier: `${randomUUID()}@test.lr`, password: "correct horse" });
  process.env.OWNER_PASSWORD = password;
  return c;
}

async function hire(admin: Client, role: string, name: string) {
  const made = await admin("POST", "/staff", { name, role, identifier: `${name}-${run}@test.lr` });
  expect(made.status).toBe(200);
  const c = client();
  await c("POST", "/auth/login", { identifier: `${name}-${run}@test.lr`, password: made.body.temporaryPassword });
  expect((await c("GET", "/classes")).status).toBe(403); // must choose a password first
  expect((await c("POST", "/auth/password", { current: made.body.temporaryPassword, next: "my own password" })).status).toBe(200);
  return { c, id: made.body.user.id as string };
}
const addStudent = async (c: Client, classId: string, firstName: string) =>
  (await c("POST", "/students", { classId, firstName, lastName: "Kollie", sex: "F", guardianPhone: "0770 123 456" })).body.id as string;

beforeAll(async () => {
  const opened = await openDb(process.env.TEST_DATABASE_URL, "memory://");
  close = opened.close;
  app = await buildApp(opened.db);
});
afterAll(async () => { await app?.close(); await close?.(); });

describe("accounts", () => {
  test("wrong passwords, signed-out requests and cross-site writes are refused", async () => {
    await makeSchool("auth");
    const c = client();
    expect((await c("GET", "/me")).status).toBe(401);
    expect((await c("POST", "/auth/login", { identifier: `auth-${run}@test.lr`, password: "nope" })).status).toBe(401);
    expect((await c("POST", "/auth/login", { identifier: `auth-${run}@test.lr`, password: "correct horse" })).status).toBe(200);
    const evil = await app.inject({ method: "POST", url: "/api/auth/logout", headers: { origin: "https://evil.example", host: "school.lr" } });
    expect(evil.statusCode).toBe(403);
  });
  test("repeated guesses are slowed down", async () => {
    const c = client();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await c("POST", "/auth/login", { identifier: `x-${run}@test.lr`, password: "bad" })).status);
    expect(codes.at(-1)).toBe(429);
  });
  test("limits follow the visitor's address when the host provides it", async () => {
    process.env.CLIENT_IP_HEADER = "true-client-ip";
    const hit = async (ip: string) => (await app.inject({
      method: "POST", url: "/api/auth/login", headers: { "true-client-ip": ip }, payload: { identifier: `ip-${run}@test.lr`, password: "bad" },
    })).statusCode;
    try {
      for (let i = 0; i < 11; i++) await hit("192.0.2.1");
      expect([await hit("192.0.2.1"), await hit("192.0.2.2")]).toEqual([429, 401]);
    } finally { delete process.env.CLIENT_IP_HEADER; }
  });
  test("new schools need a valid invite code; no codes in production means closed", async () => {
    const join = async (inviteCode?: string) => (await client()("POST", "/auth/signup", {
      schoolName: "Invited", county: "Bong", name: "Head", identifier: `${randomUUID()}@test.lr`, password: "correct horse", inviteCode,
    })).status;
    const env = { ...process.env };
    try {
      process.env.INVITE_CODES = "GANTA-7K2M9X, short";
      expect([await join(), await join("wrong-code-1"), await join("short"), await join(" ganta 7k2m9x ")]).toEqual([403, 403, 403, 200]);
      process.env.INVITE_CODES = "short";
      expect(await join("short")).toBe(403);
      delete process.env.INVITE_CODES;
      process.env.NODE_ENV = "production";
      expect(await join("")).toBe(403);
    } finally {
      process.env.NODE_ENV = env.NODE_ENV;
      delete process.env.INVITE_CODES;
    }
  });
  test("owner: signs in, makes single-use codes, sees totals only", async () => {
    const owner = client(), stranger = client();
    const join = async (inviteCode: string) => (await client()("POST", "/auth/signup", {
      schoolName: `Owned ${run}`, county: "Bong", name: "Head", identifier: `${randomUUID()}@test.lr`, password: "correct horse", inviteCode,
    })).status;
    expect((await owner("POST", "/owner/login", { password: "" })).status).toBe(404); // not switched on
    try {
      process.env.OWNER_PASSWORD = "a long owner phrase";
      expect((await owner("POST", "/owner/login", { password: "wrong" })).status).toBe(401);
      expect((await owner("POST", "/owner/login", { password: "a long owner phrase" })).status).toBe(200);
      const school = await makeSchoolAsUser();
      for (const c of [stranger, school]) {
        expect((await c("GET", "/owner")).status).toBe(401);
        expect((await c("POST", "/owner/invites", { note: "x" })).status).toBe(401);
      }
      const make = async (note: string) => (await owner("POST", "/owner/invites", { note })).body;
      const [one, two] = [await make("Ganta High"), await make("Cancelled")];
      // Two schools using one code at the same moment: only one gets in.
      expect((await Promise.all([join(one.code), join(one.code.toLowerCase())])).sort()).toEqual([200, 403]);
      expect((await owner("DELETE", `/owner/invites/${one.id}`)).status).toBe(409);
      expect((await owner("DELETE", `/owner/invites/${two.id}`)).status).toBe(200);
      expect(await join(two.code)).toBe(403);
      const seen = (await owner("GET", "/owner")).body;
      expect(seen.schools.filter((s: any) => s.name === `Owned ${run}`)).toHaveLength(1);
      expect(seen.schools.find((s: any) => s.name === `Owned ${run}`)).toMatchObject({ invite: "Ganta High", students: 0, staff: 1, ready: false });
      expect(JSON.stringify(seen)).not.toMatch(/password|hash/i);
      process.env.OWNER_PASSWORD = "another long phrase";
      expect((await owner("GET", "/owner")).status).toBe(401);
    } finally { delete process.env.OWNER_PASSWORD; }
  });
  test("owner can reset an administrator, and only an administrator", async () => {
    const { c } = await makeSchool("locked");
    const teacher = await hire(c, "teacher", "notadmin");
    const adminId = (await c("GET", "/me")).body.user.id;
    const owner = client(), who = `locked-${run}@test.lr`;
    try {
      process.env.OWNER_PASSWORD = "a long owner phrase";
      const reset = (by: Client, id: string) => by("POST", `/owner/admins/${id}/reset-password`, {});
      expect((await reset(c, adminId)).status).toBe(401);
      await owner("POST", "/owner/login", { password: "a long owner phrase" });
      const listed = (await owner("GET", "/owner")).body.schools.find((s: any) => s.name === "School locked");
      expect(listed.admins).toEqual([{ id: adminId, name: "Head", contact: who }]);
      expect((await reset(owner, teacher.id)).status).toBe(404);
      expect((await teacher.c("GET", "/me")).status).toBe(200);
      const temp = (await reset(owner, adminId)).body.temporaryPassword;
      expect((await c("GET", "/me")).status).toBe(401); // signed out everywhere
      expect((await c("POST", "/auth/login", { identifier: who, password: "correct horse" })).status).toBe(401);
      expect((await c("POST", "/auth/login", { identifier: who, password: temp })).status).toBe(200);
      expect((await c("GET", "/classes")).status).toBe(403); // until they choose their own
    } finally { delete process.env.OWNER_PASSWORD; }
  });
  test("setup runs once; deactivated staff lose access at once", async () => {
    const { c } = await makeSchool("staff");
    const t = await hire(c, "teacher", "gone");
    expect((await t.c("GET", "/me")).status).toBe(200);
    await c("PATCH", `/staff/${t.id}`, { active: false });
    expect((await t.c("GET", "/me")).status).toBe(401);
    const me = (await c("GET", "/me")).body;
    expect(me.user.passwordHash).toBeUndefined();
    expect((await c("PATCH", `/staff/${me.user.id}`, { role: "teacher" })).status).toBe(400);
  });
});

test("one school can never reach another's records", async () => {
  const one = await makeSchool("one");
  const two = await makeSchool("two");
  const sid = await addStudent(one.c, one.a, "Musu");
  const st = (await one.c("GET", `/students/${sid}`)).body;
  const enr = st.history[0].enrollmentId;
  const cs = (await one.c("GET", `/classes/${one.a}`)).body.subjects[0].id;
  const yearId = st.history[0].yearId;
  const tries: [Parameters<Client>[0], string, unknown?][] = [
    ["GET", `/students/${sid}`], ["PATCH", `/students/${sid}`, { firstName: "X" }],
    ["GET", `/classes/${one.a}`], ["PATCH", `/classes/${one.a}`, { section: "Z" }], ["DELETE", `/classes/${one.a}`],
    ["GET", `/classes/${one.a}/reports`], ["GET", `/attendance?classId=${one.a}&date=${day}`],
    ["PUT", "/attendance", { classId: one.a, date: day, entries: [{ enrollmentId: enr, status: "absent" }] }],
    ["GET", `/gradebook/${cs}`], ["PATCH", `/class-subjects/${cs}`, { teacherId: null }],
    ["PUT", "/scores", { classSubjectId: cs, term: "p1", entries: [{ enrollmentId: enr, score: 1 }] }],
    ["GET", `/fees/account/${enr}`], ["PATCH", `/enrollments/${enr}/discount`, { discount: 1, discountNote: "x" }],
    ["PATCH", `/years/${yearId}`, { name: "X" }], ["GET", `/promotion/${one.a}`],
    ["POST", "/payments", { enrollmentId: enr, amount: 100, currency: "USD", rate: 19000, method: "cash", reference: "", paidOn: day, clientKey: randomUUID() }],
    ["POST", "/students", { classId: one.a, firstName: "A", lastName: "B", sex: "F" }],
  ];
  for (const [m, u, b] of tries) expect((await two.c(m, u, b)).status, `${m} ${u}`).toBe(404);
  expect((await two.c("GET", "/students")).body.total).toBe(0);
  expect((await two.c("GET", `/classes?yearId=${yearId}`)).body).toEqual([]);
  // Someone else's enrollment slipped into your own class's list is dropped.
  const own = await two.c("PUT", "/attendance", { classId: two.a, date: day, entries: [{ enrollmentId: enr, status: "absent" }] });
  expect(own.body.saved).toBe(0);
});

test("roles: teachers keep to their classes and open periods, money stays in the office", async () => {
  const { c, a, b } = await makeSchool("roles");
  const t = await hire(c, "teacher", "teach");
  const bursar = await hire(c, "bursar", "burs");
  const registrar = await hire(c, "registrar", "reg");
  const cls = (await c("GET", `/classes/${a}`)).body;
  const [eng, math] = cls.subjects;
  await c("PATCH", `/class-subjects/${eng.id}`, { teacherId: t.id });
  const mine = await addStudent(c, a, "Mine");
  const other = await addStudent(c, b, "Other");
  const enr = (await c("GET", `/students/${mine}`)).body.history[0].enrollmentId;
  const put = (who: Client, cs: string, term: string, score: number | null = 81) =>
    who("PUT", "/scores", { classSubjectId: cs, term, entries: [{ enrollmentId: enr, score }] });

  expect((await t.c("GET", "/classes")).body.map((x: any) => x.id)).toEqual([a]);
  expect((await t.c("GET", "/students")).body.total).toBe(1);
  expect((await t.c("GET", `/students/${other}`)).status).toBe(403);
  expect((await t.c("GET", `/classes/${b}`)).status).toBe(403);
  expect((await t.c("GET", `/classes/${a}/reports`)).status).toBe(403); // sponsors only
  expect((await t.c("GET", "/fees/balances")).status).toBe(403);
  expect((await t.c("GET", "/dashboard")).body.fees).toBeNull();
  expect((await put(t.c, eng.id, "p1")).status).toBe(200);
  expect((await put(t.c, eng.id, "p2")).status).toBe(403); // closed
  expect((await put(t.c, math.id, "p1")).status).toBe(403); // someone else's subject
  expect((await put(c, math.id, "p2")).status).toBe(200);
  expect((await put(c, math.id, "p2", 101)).status).toBe(400);
  expect((await put(registrar.c, eng.id, "p1")).status).toBe(403);
  expect((await put(bursar.c, eng.id, "p1")).status).toBe(403);
  expect((await bursar.c("GET", `/gradebook/${eng.id}`)).status).toBe(403);
  expect((await registrar.c("GET", "/fees/balances")).status).toBe(403);
  expect((await bursar.c("GET", "/fees/balances")).status).toBe(200);
  expect((await c("DELETE", `/class-subjects/${eng.id}`)).status).toBe(409);
  // Clearing a mark removes it rather than storing a zero.
  await put(t.c, eng.id, "p1", null);
  expect((await t.c("GET", `/gradebook/${eng.id}`)).body.rows[0].scores).toEqual({});
});

test("attendance saves are repeatable and correctable", async () => {
  const { c, a } = await makeSchool("att");
  await addStudent(c, a, "One"); await addStudent(c, a, "Two");
  const list = (await c("GET", `/attendance?classId=${a}&date=${day}`)).body;
  expect(list.map((r: any) => r.status)).toEqual([null, null]);
  const body = { classId: a, date: day, entries: list.map((r: any) => ({ enrollmentId: r.enrollmentId, status: "present" })) };
  await c("PUT", "/attendance", body);
  body.entries[0].status = "absent";
  await c("PUT", "/attendance", body);
  expect((await c("PUT", "/attendance", body)).body.saved).toBe(2);
  const dash = (await c("GET", "/dashboard")).body;
  expect(dash.classes[0]).toMatchObject({ students: 2, marked: 2, here: 1 });
  expect(dash.trend).toEqual([{ date: day, rate: 50 }]);
  expect(dash.absent).toHaveLength(1);
  expect((await c("PUT", "/attendance", { ...body, date: `${y + 1}-06-01` })).status).toBe(400);
});

test("payments: conversion, retries, receipts, voids and balances", async () => {
  const { c, a } = await makeSchool("fees");
  const s = await addStudent(c, a, "Payer");
  const enr = (await c("GET", `/students/${s}`)).body.history[0].enrollmentId;
  const pay = (over = {}) => c("POST", "/payments", {
    enrollmentId: enr, amount: 9500_00, currency: "LRD", rate: 19000, method: "cash", reference: "", paidOn: day, clientKey: randomUUID(), ...over,
  });
  const clientKey = randomUUID();
  const [p1, retry] = [await pay({ clientKey }), await pay({ clientKey })];
  expect(p1.body).toMatchObject({ receiptNo: 1, credited: 50_00 });
  expect(retry.body.id).toBe(p1.body.id);
  // The same payment sent twice at the same moment still counts once.
  const k = randomUUID();
  const twins = await Promise.all([pay({ clientKey: k, amount: 10_00, currency: "USD" }), pay({ clientKey: k, amount: 10_00, currency: "USD" })]);
  expect(twins[0]!.body.id).toBe(twins[1]!.body.id);
  expect((await pay({ method: "orange_money" })).status).toBe(400);
  expect((await pay({ amount: 0 })).status).toBe(400);
  await c("PATCH", `/enrollments/${enr}/discount`, { discount: 25_00, discountNote: "Sibling" });
  const acct = async () => (await c("GET", `/fees/account/${enr}`)).body;
  expect(await acct()).toMatchObject({ billed: 225_00, paid: 60_00, balance: 140_00 });
  expect((await c("GET", `/payments/${p1.body.id}`)).body.balanceAfter).toBe(150_00);
  // A new exchange rate leaves old receipts alone.
  await c("PATCH", "/school", { rate: 25000 });
  expect((await acct()).paid).toBe(60_00);
  expect((await c("PATCH", "/school", { currency: "LRD" })).status).toBe(409);
  expect((await c("POST", `/payments/${p1.body.id}/void`, { reason: "" })).status).toBe(400);
  expect((await c("POST", `/payments/${p1.body.id}/void`, { reason: "Wrong student" })).status).toBe(200);
  expect(await acct()).toMatchObject({ paid: 10_00, balance: 190_00 });
  expect((await c("GET", "/fees/balances")).body[0].balance).toBe(190_00);
  expect((await c("GET", "/dashboard")).body.fees).toMatchObject({ expected: 200_00, paid: 10_00 });
});

test("students: import is all-or-nothing, edits keep what they leave out, moves carry marks", async () => {
  const { c, a, b } = await makeSchool("stud");
  const row = { firstName: "Saah", lastName: "Weah", sex: "M", classId: a };
  expect((await c("POST", "/students/import", { rows: [row, { ...row, sex: "?" }] })).status).toBe(400);
  expect((await c("GET", "/students")).body.total).toBe(0);
  expect((await c("POST", "/students/import", { rows: [row, { ...row, firstName: "Hawa", sex: "F", guardianPhone: "0886 111 222" }] })).body.added).toBe(2);
  const list = (await c("GET", "/students?q=hawa")).body.rows;
  expect(list[0]).toMatchObject({ studentNo: "0002", guardianPhone: "+231886111222" });
  expect((await c("GET", "/students?q=%25")).body.total).toBe(0);
  const id = list[0].id;
  await c("PATCH", `/students/${id}`, { firstName: "Hawah" });
  expect((await c("GET", `/students/${id}`)).body.student).toMatchObject({ firstName: "Hawah", guardianPhone: "+231886111222", sex: "F" });

  const eng = (await c("GET", `/classes/${a}`)).body.subjects.find((s: any) => s.name === "English").id;
  await c("PUT", "/scores", { classSubjectId: eng, term: "p1", entries: [{ enrollmentId: list[0].enrollmentId, score: 77 }] });
  await c("PATCH", `/students/${id}`, { classId: b });
  const rep = (await c("GET", `/classes/${b}/reports`)).body;
  expect(rep.rows[0].lines.find((l: any) => l.subject === "English").marks.p1).toBe(77);
  expect((await c("DELETE", `/classes/${b}`)).status).toBe(409);
});

test("year end: report cards, a new year, and promotion", async () => {
  const { c, a } = await makeSchool("year");
  const [top, low] = [await addStudent(c, a, "Top"), await addStudent(c, a, "Low")];
  const cls = (await c("GET", `/classes/${a}`)).body;
  for (const s of cls.subjects) for (const term of ["p1", "p2", "p3", "e1", "p4", "p5", "p6", "e2"])
    await c("PUT", "/scores", { classSubjectId: s.id, term, entries: cls.roster.map((r: any) => ({ enrollmentId: r.enrollmentId, score: r.id === top ? 90 : 60 })) });
  const rep = (await c("GET", `/classes/${a}/reports`)).body;
  const t = rep.rows.find((r: any) => r.studentId === top);
  expect([t.averages.year, t.positions.year, rep.rows.find((r: any) => r.studentId === low).positions.year]).toEqual([90, 1, 2]);

  expect((await c("GET", `/promotion/${a}`)).status).toBe(400);
  const ny = { name: "Next", startsOn: `${y}-01-02`, endsOn: `${y + 2}-01-01` };
  expect((await c("POST", "/years", ny)).status).toBe(200);
  const next = (await c("GET", "/classes")).body;
  expect(next).toHaveLength(3);
  expect(next[0]).toMatchObject({ subjects: 2, students: 0 });
  expect((await c("GET", "/fees/items")).body).toHaveLength(2);
  const p = (await c("GET", `/promotion/${a}`)).body.rows;
  expect(p.find((r: any) => r.studentId === low)).toMatchObject({ average: 60, failed: 2, placedIn: null });
  const place = { entries: [{ studentId: top, to: next[2].id }, { studentId: low, to: next[0].id }] };
  expect((await c("POST", `/promotion/${a}`, place)).status).toBe(200);
  expect((await c("POST", `/promotion/${a}`, place)).status).toBe(200);
  expect((await c("GET", `/students/${top}`)).body.history).toHaveLength(2);
  // The old year is still readable.
  expect((await c("GET", `/classes/${a}/reports`)).body.rows).toHaveLength(2);
});
