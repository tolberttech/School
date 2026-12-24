import { expect, test } from "vitest";
import { convert, money, normalizePhone } from "@shared/domain";
import { ordinal, overall, positions, semesterAverage, yearAverage } from "@shared/grading";

const rules = { passMark: 70, examWeight: 50 };
const first = { p1: 80, p2: 70, p3: 75, e1: 65 };

test("semester average blends periods with the exam", () => {
  expect(semesterAverage(first, 1, rules)).toBe(70);
  expect(semesterAverage(first, 1, { ...rules, examWeight: 25 })).toBe(72.5);
});
test("no semester average until every mark is in, and zero counts as a mark", () => {
  expect(semesterAverage({ p1: 80, p2: 70, p3: 75 }, 1, rules)).toBeNull();
  expect(semesterAverage({ ...first, e1: 0 }, 1, rules)).toBe(37.5);
});
test("year average is not rounded twice", () => {
  // Semesters are 70.05 and 70, so the year is 70.025 → 70. Averaging the rounded 70.1 would give 70.1.
  const s = { p1: 70.1, p2: 70.1, p3: 70.1, e1: 70, p4: 70, p5: 70, p6: 70, e2: 70 };
  expect(yearAverage(s, rules)).toBe(70);
  expect(yearAverage(first, rules)).toBeNull();
});
test("positions share ties and skip students without an average", () => {
  expect(positions([90, 85, 85, 80, null])).toEqual([1, 2, 2, 4, null]);
  expect(overall([80, null])).toBeNull();
  expect(overall([])).toBeNull();
  expect([1, 2, 3, 4, 11, 12, 13, 21, 112].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "112th"]);
});
test("currency conversion", () => {
  expect(convert(19000_00, "LRD", "USD", 19000)).toBe(100_00);
  expect(convert(100_00, "USD", "LRD", 19000)).toBe(19000_00);
  expect(money(-1250_50, "LRD")).toBe("−L$1,250.50");
});
test("phone numbers settle on one form", () => {
  for (const p of ["0770 123 456", "770123456", "+231 770-123-456", "00231770123456", "231770123456", "+2310770123456"])
    expect(normalizePhone(p)).toBe("+231770123456");
  expect(normalizePhone("123")).toBeNull();
});
