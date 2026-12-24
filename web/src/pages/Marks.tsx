import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { className, TERM_NAMES, TERM_SHORT, TERMS, type Term } from "@shared/domain";
import { semesterAverage, yearAverage, type Scores } from "@shared/grading";
import { api } from "../api";
import { store } from "../offline";
import { useMe } from "../session";
import { Empty, ErrorNote, Field, Head, Load, Mark, useAction, useGet } from "../ui/kit";

type Sheet = { id: string; classId: string; level: number; section: string; subject: string; teacher: string | null };
type Book = { editable: Term[]; rows: { enrollmentId: string; studentNo: string; firstName: string; lastName: string; scores: Scores }[] };
const valid = (v: string) => v.trim() === "" || (/^\d{1,3}(\.\d)?$/.test(v.trim()) && Number(v) <= 100);

export default function Marks() {
  const { user, school, year } = useMe();
  const [params, setParams] = useSearchParams();
  const sheetsQ = useGet<Sheet[]>("/teaching");
  const sheet = sheetsQ.data?.find((s) => s.id === params.get("sheet")) ?? sheetsQ.data?.[0];
  const term = (TERMS as readonly string[]).includes(params.get("term") ?? "") ? (params.get("term") as Term) : year?.openTerms.at(-1) ?? "p1";
  const bookQ = useGet<Book>(sheet ? `/gradebook/${sheet.id}` : null);
  const book = bookQ.data;
  const key = `marks.${user.id}.${sheet?.id}.${term}`;
  // Only changed cells are held, and they survive a closed browser or a power cut.
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [restored, setRestored] = useState(false);
  const { busy, error, setError, run } = useAction();
  const table = useRef<HTMLTableElement>(null);
  useEffect(() => {
    const d = store.get<Record<string, string>>(key) ?? {};
    setDraft(d); setRestored(Object.keys(d).length > 0); setError("");
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const canEdit = !!book?.editable.includes(term);
  const saved = (id: string) => { const v = book?.rows.find((r) => r.enrollmentId === id)?.scores[term]; return v == null ? "" : String(v); };
  function type(id: string, v: string) {
    const next = { ...draft, [id]: v };
    if (v === saved(id)) delete next[id];
    setDraft(next);
    if (Object.keys(next).length) store.set(key, next); else store.del(key);
  }
  const drop = () => { store.del(key); setDraft({}); setRestored(false); };
  const live = book?.rows.filter((r) => draft[r.enrollmentId] !== undefined) ?? [];
  const bad = live.filter((r) => !valid(draft[r.enrollmentId]!));
  const save = () => run(async () => {
    await api("/scores", "PUT", {
      classSubjectId: sheet!.id, term,
      entries: live.map((r) => ({ enrollmentId: r.enrollmentId, score: draft[r.enrollmentId]!.trim() === "" ? null : Number(draft[r.enrollmentId]) })),
    });
    await bookQ.refetch();
    drop();
  }, "Marks saved.");

  const classes = useMemo(() => [...new Map(sheetsQ.data?.map((s) => [s.classId, s])).values()], [sheetsQ.data]);
  const go = (p: Record<string, string>) => setParams({ ...(sheet && { sheet: sheet.id }), term, ...p }, { replace: true });

  return (
    <>
      <Head title="Marks" sub={sheet && `${sheet.subject}, ${className(sheet)}`} />
      <Load q={sheetsQ}>{!sheet ? <div className="panel"><Empty title="No subjects yet">{user.role === "teacher" ? "Your administrator has not assigned you a subject to teach." : "Add subjects to a class first."}</Empty></div> : <>
        <div className="grid-2 filters" style={{ marginBottom: 16, maxWidth: 760 }}>
          <Field label="Class"><select value={sheet.classId} onChange={(e) => go({ sheet: (sheetsQ.data!.find((s) => s.classId === e.target.value && s.subject === sheet.subject) ?? sheetsQ.data!.find((s) => s.classId === e.target.value)!).id })}>{classes.map((c) => <option key={c.classId} value={c.classId}>{className(c)}</option>)}</select></Field>
          <Field label="Subject"><select value={sheet.id} onChange={(e) => go({ sheet: e.target.value })}>{sheetsQ.data!.filter((s) => s.classId === sheet.classId).map((s) => <option key={s.id} value={s.id}>{s.subject}</option>)}</select></Field>
          <Field label="Marking"><select value={term} onChange={(e) => go({ term: e.target.value })}>{TERMS.map((t) => <option key={t} value={t}>{TERM_NAMES[t]}{year?.openTerms.includes(t) ? " (open)" : ""}</option>)}</select></Field>
        </div>
        <Load q={bookQ}>{book && (!book.rows.length ? <div className="panel"><Empty title="No students in this class" /></div> : <>
          {!canEdit && <p className="note" style={{ marginBottom: 16 }}>{user.role === "registrar" ? "You can read these marks. Teachers and administrators enter them." : `The ${TERM_NAMES[term]} is closed. Ask your administrator to open it if you need to enter marks.`}</p>}
          {restored && canEdit && live.length > 0 && <p className="note warn sync"><span className="grow">Marks you typed earlier were never saved. They are filled in below.</span><button className="btn" onClick={drop}>Discard them</button></p>}
          <section className="panel">
            <div className="table-wrap"><table ref={table}>
              <thead><tr><th>Student</th>
                {TERMS.map((t) => t === term ? <th key={t} className="r now">{TERM_NAMES[t]}</th> : <th key={t} className="r hide-s">{TERM_SHORT[t]}</th>)}
                <th className="r hide-s">Sem. 1</th><th className="r hide-s">Sem. 2</th><th className="r hide-s">Year</th></tr></thead>
              <tbody>{book.rows.map((r, i) => {
                const v = draft[r.enrollmentId] ?? saved(r.enrollmentId);
                const ok = valid(v);
                const s: Scores = { ...r.scores, [term]: v.trim() === "" || !ok ? null : Number(v) };
                return (
                  <tr key={r.enrollmentId}><td><strong>{r.lastName}</strong>, {r.firstName}</td>
                    {TERMS.map((t) => t !== term ? <td key={t} className="r hide-s"><Mark v={s[t]} pass={school.passMark} /></td> : (
                      <td key={t} className="r now">{canEdit ? (
                        <input className={`input mark ${ok && v !== "" && Number(v) < school.passMark ? "fail" : ""}`} inputMode="decimal" autoComplete="off" enterKeyHint="next"
                          aria-label={`${r.firstName} ${r.lastName}, ${TERM_NAMES[t]}`} aria-invalid={!ok} data-i={i} value={v}
                          onFocus={(e) => e.target.select()} onChange={(e) => type(r.enrollmentId, e.target.value)}
                          onKeyDown={(e) => {
                            const step = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                            if (step) { e.preventDefault(); table.current?.querySelector<HTMLInputElement>(`[data-i="${i + step}"]`)?.focus(); }
                          }} />
                      ) : <Mark v={r.scores[t]} pass={school.passMark} />}</td>
                    ))}
                    <td className="r hide-s"><Mark v={semesterAverage(s, 1, school)} pass={school.passMark} /></td>
                    <td className="r hide-s"><Mark v={semesterAverage(s, 2, school)} pass={school.passMark} /></td>
                    <td className="r hide-s"><strong><Mark v={yearAverage(s, school)} pass={school.passMark} /></strong></td></tr>
                );
              })}</tbody>
            </table></div>
            {canEdit && <div className="savebar stick">
              <span className={bad.length ? "fail" : "muted"}>{bad.length ? "Marks run from 0 to 100, with one decimal at most." : live.length ? `${live.length} ${live.length === 1 ? "mark" : "marks"} not saved` : "All marks saved"}</span>
              <button className="btn primary" disabled={!live.length || !!bad.length || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save marks"}</button>
              {error && <div style={{ width: "100%" }}><ErrorNote>{error}</ErrorNote></div>}
            </div>}
          </section>
        </>)}</Load>
      </>}</Load>
    </>
  );
}
