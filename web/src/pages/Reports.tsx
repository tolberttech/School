import { Printer } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { className } from "@shared/domain";
import { ordinal } from "@shared/grading";
import { useMe, type Me } from "../session";
import { Empty, Field, Head, Load, Mark, phoneText, useGet } from "../ui/kit";

const COLS = [["p1", "1st"], ["p2", "2nd"], ["p3", "3rd"], ["e1", "Exam"], ["s1", "Sem. 1"], ["p4", "4th"], ["p5", "5th"], ["p6", "6th"], ["e2", "Exam"], ["s2", "Sem. 2"], ["year", "Year"]] as const;
const AVG = new Set(["s1", "s2", "year"]);
type Marks = Record<string, number | null | undefined>;
type Report = {
  level: number; section: string; year: string; sponsor: string | null;
  rows: { studentId: string; studentNo: string; firstName: string; middleName: string; lastName: string; lines: { subject: string; marks: Marks }[]; averages: Marks; positions: Marks; days: Marks }[];
};

function Card({ r, rep, school, places }: { r: Report["rows"][number]; rep: Report; school: Me["school"]; places: boolean }) {
  const pass = school.passMark;
  return (
    <article className="card"><div className="cloth" aria-hidden /><div className="in">
      <div className="card-head" style={{ marginTop: 14 }}><h2>{school.name}</h2>
        <p>{[school.city, `${school.county} County`, school.phone && phoneText(school.phone)].filter(Boolean).join(", ")}</p>
        {school.motto && <p className="muted">{school.motto}</p>}</div>
      <dl className="card-who">
        <div><dt>Student</dt><dd>{r.firstName} {r.middleName} {r.lastName}</dd></div><div><dt>Number</dt><dd>{r.studentNo}</dd></div>
        <div><dt>Class</dt><dd>{className(rep)}</dd></div><div><dt>Academic year</dt><dd>{rep.year}</dd></div></dl>
      <div className="table-wrap"><table className="marksheet">
        <thead><tr><th>Subject</th>{COLS.map(([k, l]) => <th key={k} className={AVG.has(k) ? "avg" : ""}>{l}</th>)}</tr></thead>
        <tbody>{r.lines.map((l) => <tr key={l.subject}><td>{l.subject}</td>{COLS.map(([k]) => <td key={k} className={AVG.has(k) ? "avg" : ""}><Mark v={l.marks[k]} pass={pass} /></td>)}</tr>)}</tbody>
        <tfoot><tr><th>Average</th>{COLS.map(([k]) => <td key={k}><Mark v={r.averages[k]} pass={pass} /></td>)}</tr>
          {places && <tr><th>Class position</th>{COLS.map(([k]) => <td key={k}>{r.positions[k] ? ordinal(r.positions[k]!) : <span className="muted">·</span>}</td>)}</tr>}</tfoot>
      </table></div>
      <p className="small muted" style={{ marginTop: 12 }}>Pass mark {pass}. Semester average: periods {100 - school.examWeight}%, exam {school.examWeight}%. Days absent: {r.days.absent ?? 0}. Days late: {r.days.late ?? 0}.{places && ` ${rep.rows.length} students in class.`}</p>
      <div className="signs"><div>Class sponsor{rep.sponsor && <><br />{rep.sponsor}</>}</div><div>Principal{school.principal && <><br />{school.principal}</>}</div><div>Parent or guardian</div></div>
    </div></article>
  );
}

export default function Reports() {
  const { user, school } = useMe();
  const [params, setParams] = useSearchParams();
  const classes = useGet<{ id: string; level: number; section: string; sponsorId: string | null; students: number }[]>("/classes");
  const mine = classes.data?.filter((c) => user.role !== "teacher" || c.sponsorId === user.id);
  const classId = params.get("class") ?? mine?.find((c) => c.students > 0)?.id ?? "";
  const student = params.get("student") ?? "";
  const q = useGet<Report>(classId ? `/classes/${classId}/reports` : null);
  const [places, setPlaces] = useState(true);
  const rep = q.data;
  const rows = rep?.rows.filter((r) => !student || r.studentId === student) ?? [];
  return (
    <>
      <Head title="Report cards" sub={rep && `${className(rep)}, ${rep.year}`}>
        {rows.length > 0 && <button className="btn primary" onClick={() => window.print()}><Printer size={18} aria-hidden />Print {rows.length === 1 ? "this card" : `${rows.length} cards`}</button>}</Head>
      <Load q={classes}>{!classId ? <div className="panel"><Empty title="No report cards to print">{user.role === "teacher" ? "Class sponsors print report cards. You are not a sponsor this year." : "Report cards appear once a class has students."}</Empty></div> : <>
        <div className="grid-2 filters no-print" style={{ marginBottom: 16, maxWidth: 760, alignItems: "end" }}>
          <Field label="Class"><select value={classId} onChange={(e) => setParams({ class: e.target.value })}>
            {rep && !mine?.some((c) => c.id === classId) && <option value={classId}>{className(rep)}, {rep.year}</option>}{mine?.map((c) => <option key={c.id} value={c.id}>{className(c)}</option>)}</select></Field>
          <Field label="Student"><select value={student} onChange={(e) => setParams({ class: classId, ...(e.target.value && { student: e.target.value }) })}><option value="">Everyone</option>{rep?.rows.map((r) => <option key={r.studentId} value={r.studentId}>{r.lastName}, {r.firstName}</option>)}</select></Field>
          <label className="check"><input type="checkbox" checked={places} onChange={(e) => setPlaces(e.target.checked)} />Show class position</label></div>
        <Load q={q}>{rep && (rows.length ? <div className="cards">{rows.map((r) => <Card key={r.studentId} r={r} rep={rep} school={school} places={places} />)}</div>
          : <div className="panel"><Empty title="No students in this class" /></div>)}</Load>
      </>}</Load>
    </>
  );
}
