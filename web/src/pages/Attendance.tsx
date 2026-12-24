import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { ATTENDANCE, className, type AttendanceStatus } from "@shared/domain";
import { api, type ApiError } from "../api";
import { discard, enqueue, pendingFor, store } from "../offline";
import { useMe } from "../session";
import { Empty, ErrorNote, Field, fmtDate, Head, toast, today, useGet } from "../ui/kit";
import { useQueryClient } from "@tanstack/react-query";

type Cls = { id: string; level: number; section: string; students: number };
type Row = { enrollmentId: string; firstName: string; lastName: string; studentNo: string; status: AttendanceStatus | null };
const LETTER: Record<AttendanceStatus, string> = { present: "P", absent: "A", late: "L", excused: "E" };
const NAME: Record<AttendanceStatus, string> = { present: "Present", absent: "Absent", late: "Late", excused: "Excused" };

export default function Attendance() {
  const { user, year } = useMe();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const classesQ = useGet<Cls[]>("/classes");
  const classesKey = `classes.${user.id}`;
  useEffect(() => { if (classesQ.data) store.set(classesKey, classesQ.data); }, [classesQ.data, classesKey]);
  const classes = classesQ.data ?? store.get<Cls[]>(classesKey) ?? undefined;
  const classId = params.get("class") ?? classes?.find((c) => c.students > 0)?.id ?? "";
  const date = params.get("date") ?? today();
  const cls = classes?.find((c) => c.id === classId);

  const rollQ = useGet<Row[]>(classId ? `/attendance?classId=${classId}&date=${date}` : null);
  const rosterKey = `roster.${user.id}.${classId}`;
  useEffect(() => { if (rollQ.data) store.set(rosterKey, rollQ.data.map((r) => ({ ...r, status: null }))); }, [rollQ.data, rosterKey]);

  // Save the other rolls too, so any class can be marked offline later.
  useEffect(() => {
    for (const c of classesQ.data ?? []) {
      const key = `roster.${user.id}.${c.id}`;
      if (c.students && !store.get(key)) void api<Row[]>(`/attendance?classId=${c.id}&date=${date}`).then((rows) => store.set(key, rows.map((r) => ({ ...r, status: null })))).catch(() => {});
    }
  }, [classesQ.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const offline = !rollQ.data && !!rollQ.error;
  const rows = useMemo(() => rollQ.data ?? (offline ? store.get<Row[]>(rosterKey) : null), [rollQ.data, offline, rosterKey]);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slot = `${classId}|${date}`;
  const [shown, setShown] = useState("");
  useEffect(() => {
    if (!rows || (dirty && shown === slot)) return; // never overwrite taps with a background refresh
    const waiting = pendingFor(classId, date);
    setMarks(Object.fromEntries([
      ...rows.filter((r) => r.status).map((r) => [r.enrollmentId, r.status!]),
      ...(waiting?.entries.map((e) => [e.enrollmentId, e.status]) ?? []),
    ]));
    setDirty(false); setShown(slot); setError("");
  }, [rows, slot]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (id: string, s: AttendanceStatus) => { setMarks((m) => ({ ...m, [id]: s })); setDirty(true); };
  const unmarked = rows?.filter((r) => !marks[r.enrollmentId]) ?? [];
  const count = (s: AttendanceStatus) => rows?.filter((r) => marks[r.enrollmentId] === s).length ?? 0;
  const go = (k: string, v: string) => {
    if (dirty && !confirm("Leave this roll without saving it?")) return;
    setDirty(false); setParams({ class: classId, date, [k]: v }, { replace: true });
  };

  async function save() {
    if (!rows || !cls) return;
    const entries = rows.filter((r) => marks[r.enrollmentId]).map((r) => ({ enrollmentId: r.enrollmentId, status: marks[r.enrollmentId]! }));
    setBusy(true); setError("");
    try {
      await api("/attendance", "PUT", { classId, date, entries });
      const old = pendingFor(classId, date);
      if (old) discard(old.stamp);
      setDirty(false);
      toast(`Roll saved for ${className(cls)}.`);
      void qc.invalidateQueries();
    } catch (e) {
      if (!(e as ApiError).offline) setError((e as Error).message);
      else if (enqueue({ classId, date, entries, label: className(cls) })) { setDirty(false); toast("Saved on this device. It will send when the network returns."); }
      else setError("There is no network, and this device has no room to keep the roll. Free some space or write it down.");
    } finally { setBusy(false); }
  }

  return (
    <>
      <Head title="Attendance" sub={fmtDate(date, { weekday: "long", day: "numeric", month: "long" })} />
      {classes && !classes.length ? <div className="panel"><Empty title="No classes yet">{user.role === "teacher" ? "Your administrator has not assigned you to a class." : "Add a class first."}</Empty></div> : <>
        <div className="grid-2 filters" style={{ marginBottom: 16, maxWidth: 560 }}>
          <Field label="Class"><select value={classId} onChange={(e) => go("class", e.target.value)}>{classes?.map((c) => <option key={c.id} value={c.id}>{className(c)}</option>)}</select></Field>
          <Field label="Date"><input type="date" value={date} min={year?.startsOn} max={today()} onChange={(e) => e.target.value && go("date", e.target.value)} /></Field>
        </div>
        {!rows ? (offline
          ? <div className="panel"><Empty title="This class is not saved on this device" action={<button className="btn" onClick={() => void rollQ.refetch()}>Try again</button>}>{rollQ.error?.message} Open Attendance once with a connection, and the lists stay here for later.</Empty></div>
          : <p className="loading">Loading…</p>)
          : !rows.length ? <div className="panel"><Empty title="No students in this class" /></div> : (
            <section className="panel">
              <header>
                <p className="num"><strong>{count("present") + count("late")}</strong> here, <strong>{count("absent")}</strong> absent, <strong>{count("excused")}</strong> excused</p>
                {unmarked.length > 0 && <button className="btn" onClick={() => { setMarks((m) => ({ ...Object.fromEntries(rows.map((r) => [r.enrollmentId, "present" as const])), ...m })); setDirty(true); }}>
                  {unmarked.length === rows.length ? "Mark everyone present" : "Mark the rest present"}</button>}
              </header>
              <ol className="roll" style={{ marginTop: 12, borderTop: "1px solid var(--line)" }}>
                {rows.map((r, i) => (
                  <li key={r.enrollmentId}><span className="no num">{i + 1}</span><span>{r.lastName}, {r.firstName}</span>
                    <span className="marks" role="radiogroup" aria-label={`${r.firstName} ${r.lastName}`}>
                      {ATTENDANCE.map((s) => (
                        <label key={s} className={s} title={NAME[s]}><input type="radio" name={r.enrollmentId} aria-label={NAME[s]} checked={marks[r.enrollmentId] === s} onChange={() => set(r.enrollmentId, s)} />{LETTER[s]}</label>
                      ))}
                    </span></li>
                ))}
              </ol>
              <div className="savebar stick">
                <span className="muted">{dirty ? unmarked.length ? `${unmarked.length} not marked yet` : "Not saved yet" : unmarked.length ? "P present, A absent, L late, E excused" : pendingFor(classId, date) ? "Waiting to send" : "Saved"}</span>
                <button className="btn primary" disabled={!dirty || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save roll"}</button>
                {error && <div style={{ width: "100%" }}><ErrorNote>{error}</ErrorNote></div>}
              </div>
            </section>
          )}
      </>}
    </>
  );
}
