/** Facts about how Liberian schools run, shared by the API and the web app. */

export const PRODUCT_NAME = "Rollbook";

export const COUNTIES = [
  "Bomi", "Bong", "Gbarpolu", "Grand Bassa", "Grand Cape Mount", "Grand Gedeh",
  "Grand Kru", "Lofa", "Margibi", "Maryland", "Montserrado", "Nimba",
  "River Cess", "River Gee", "Sinoe",
] as const;

export type Division = "early" | "elementary" | "junior" | "senior";

export const LEVELS: { code: number; name: string; division: Division }[] = [
  { code: 1, name: "Nursery", division: "early" },
  { code: 2, name: "Kindergarten 1", division: "early" },
  { code: 3, name: "Kindergarten 2", division: "early" },
  ...Array.from({ length: 12 }, (_, i) => ({
    code: i + 4,
    name: `Grade ${i + 1}`,
    division: (i < 6 ? "elementary" : i < 9 ? "junior" : "senior") as Division,
  })),
];
export const LAST_LEVEL = 15;

export const DIVISIONS: Record<Division, string> = {
  early: "Early childhood",
  elementary: "Elementary",
  junior: "Junior high",
  senior: "Senior high",
};

export const levelName = (code: number) => LEVELS.find((l) => l.code === code)?.name ?? "Unknown";
export const divisionOf = (code: number): Division =>
  LEVELS.find((l) => l.code === code)?.division ?? "elementary";
export const className = (c: { level: number; section: string }) =>
  c.section ? `${levelName(c.level)} ${c.section}` : levelName(c.level);

/** Starting subject lists. Schools edit these during setup. */
export const SUBJECT_PRESETS: Record<Division, string[]> = {
  early: ["Phonics", "Numbers", "Writing", "Coloring & Drawing", "Bible"],
  elementary: ["English", "Reading", "Mathematics", "General Science", "Social Studies", "Health Science", "Physical Education", "Bible"],
  junior: ["English", "Literature", "Mathematics", "General Science", "Geography", "History", "Civics", "Physical Education"],
  senior: ["English", "Literature", "Mathematics", "Biology", "Chemistry", "Physics", "Economics", "Geography", "History"],
};

export const TERMS = ["p1", "p2", "p3", "e1", "p4", "p5", "p6", "e2"] as const;
export type Term = (typeof TERMS)[number];
export const TERM_NAMES: Record<Term, string> = {
  p1: "1st period", p2: "2nd period", p3: "3rd period", e1: "1st semester exam",
  p4: "4th period", p5: "5th period", p6: "6th period", e2: "2nd semester exam",
};
export const TERM_SHORT: Record<Term, string> = {
  p1: "1st", p2: "2nd", p3: "3rd", e1: "Exam", p4: "4th", p5: "5th", p6: "6th", e2: "Exam",
};

export const ROLES = ["admin", "registrar", "bursar", "teacher"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_NAMES: Record<Role, string> = {
  admin: "Administrator", registrar: "Registrar", bursar: "Business office", teacher: "Teacher",
};

export const ATTENDANCE = ["present", "absent", "late", "excused"] as const;
export type AttendanceStatus = (typeof ATTENDANCE)[number];

export const CURRENCIES = ["LRD", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const PAYMENT_METHODS = ["cash", "orange_money", "mtn_momo", "bank"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHOD_NAMES: Record<PaymentMethod, string> = {
  cash: "Cash", orange_money: "Orange Money", mtn_momo: "MTN MoMo", bank: "Bank deposit",
};

export const STUDENT_STATUSES = ["active", "withdrawn", "graduated"] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

/**
 * Money is held in whole cents. `rate` is LRD cents per 1 USD (190.00 → 19000),
 * so conversion stays in integers until the final rounding.
 */
export function convert(cents: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return cents;
  return from === "LRD" ? Math.round((cents * 100) / rate) : Math.round((cents * rate) / 100);
}

export function money(cents: number, currency: Currency): string {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(cents) / 100;
  const digits = Number.isInteger(abs) ? 0 : 2;
  const n = abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: 2 });
  return `${sign}${currency === "LRD" ? "L$" : "US$"}${n}`;
}

/** Liberian numbers arrive as 0770 123 456, 770123456, +231770123456 … store one form. */
export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+") && !d.startsWith("+231")) return /^\+\d{8,15}$/.test(d) ? d : null;
  d = d.replace(/^\+/, "").replace(/^00/, "");
  if (d.startsWith("231")) d = d.slice(3);
  d = d.replace(/^0/, "");
  return /^\d{7,9}$/.test(d) ? `+231${d}` : null;
}
