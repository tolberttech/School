/**
 * Attendance keeps working without a network. Saves wait on this device, per user,
 * and are sent when a connection returns. The server treats a repeat as the same save.
 */
import { useSyncExternalStore } from "react";
import type { AttendanceStatus } from "@shared/domain";
import { api, ApiError } from "./api";

export type Pending = {
  classId: string; date: string; label: string; stamp: number; error?: string;
  entries: { enrollmentId: string; status: AttendanceStatus }[];
};

export const store = {
  get<T>(key: string): T | null {
    try { return JSON.parse(localStorage.getItem(`rb.${key}`) ?? "null"); } catch { return null; }
  },
  /** False when the phone's storage is full or blocked. */
  set(key: string, value: unknown): boolean {
    try { localStorage.setItem(`rb.${key}`, JSON.stringify(value)); return true; } catch { return false; }
  },
  del(key: string) { try { localStorage.removeItem(`rb.${key}`); } catch { /* storage blocked */ } },
  clear() {
    try { Object.keys(localStorage).filter((k) => k.startsWith("rb.")).forEach((k) => localStorage.removeItem(k)); } catch { /* storage blocked */ }
  },
};

let user = "";
let list: Pending[] = [];
const listeners = new Set<() => void>();
const write = (next: Pending[]) => {
  const ok = store.set(`queue.${user}`, next);
  if (ok) { list = next; listeners.forEach((f) => f()); }
  return ok;
};

export function useQueueFor(userId: string) {
  user = userId;
  list = store.get<Pending[]>(`queue.${userId}`) ?? [];
  listeners.forEach((f) => f());
}
export const usePending = () =>
  useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => list);
export const pendingFor = (classId: string, date: string) => list.find((p) => p.classId === classId && p.date === date);

export function enqueue(p: Omit<Pending, "stamp">) {
  return write([...list.filter((x) => x.classId !== p.classId || x.date !== p.date), { ...p, stamp: Date.now() }]);
}
export const discard = (stamp: number) => write(list.filter((p) => p.stamp !== stamp));

let running = false;
/** Sends what is waiting. Resolves to the number sent. */
export async function flush(): Promise<number> {
  if (running || !list.length) return 0;
  running = true;
  let sent = 0;
  try {
    for (const p of list.filter((x) => !x.error)) {
      try {
        await api("/attendance", "PUT", { classId: p.classId, date: p.date, entries: p.entries });
        discard(p.stamp); // A newer save for the same roll has its own stamp and stays.
        sent++;
      } catch (e) {
        const s = (e as ApiError).status;
        if (s === 0 || s === 401 || s === 429 || s >= 500) break;
        write(list.map((x) => (x.stamp === p.stamp ? { ...x, error: (e as Error).message } : x)));
      }
    }
  } finally { running = false; }
  return sent;
}
