import { TERMS, type Term } from "./domain";

export type Scores = Partial<Record<Term, number | null>>;
export type Rules = { passMark: number; examWeight: number };

const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function rawSemester(s: Scores, half: 1 | 2, r: Rules): number | null {
  const [a, b, c, e] = (half === 1 ? TERMS.slice(0, 4) : TERMS.slice(4)).map((t) => s[t]);
  if (a == null || b == null || c == null || e == null) return null;
  const w = r.examWeight / 100;
  return mean([a, b, c]) * (1 - w) + e * w;
}

/** Semester average: the three period marks averaged, blended with the exam. Null until all four are in. */
export function semesterAverage(s: Scores, half: 1 | 2, r: Rules): number | null {
  const v = rawSemester(s, half, r);
  return v == null ? null : round1(v);
}

/** Year average is the mean of the two semesters, computed before rounding. */
export function yearAverage(s: Scores, r: Rules): number | null {
  const a = rawSemester(s, 1, r);
  const b = rawSemester(s, 2, r);
  return a == null || b == null ? null : round1((a + b) / 2);
}

/** Average across subjects, only when every subject has a value. */
export function overall(values: (number | null | undefined)[]): number | null {
  if (!values.length || values.some((v) => v == null)) return null;
  return round1(mean(values as number[]));
}

/** Class position. Ties share a place (1, 2, 2, 4). Students without an average are unplaced. */
export function positions(averages: (number | null)[]): (number | null)[] {
  return averages.map((a) =>
    a == null ? null : 1 + averages.filter((b) => b != null && b > a).length);
}

export const ordinal = (n: number) => {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
};
